const express = require('express');
const crypto = require('crypto');
const { randomUUID } = require('crypto');
const { readStore, writeStore } = require('../db/database');
const { getRazorpay } = require('../db/razorpay-client');

const router = express.Router();

// This is a REAL gateway integration — Razorpay's test mode is free (no
// KYC, no charges, sandboxed money) but every call here hits Razorpay's
// actual API. See README.md for how to get free test keys and test cards.
//
// Flow:
//   1. POST /create-order  — server asks Razorpay for an order, returns
//      { paymentId, razorpayOrderId, keyId } to the browser.
//   2. Browser opens Razorpay Checkout with those values. The customer
//      pays inside Razorpay's own hosted UI (cards, UPI, wallets, netbanking
//      — Razorpay decides what's on offer, we don't build any of that UI).
//   3. Razorpay's success handler gives the browser back a payment id,
//      order id, and signature. Browser sends those to:
//   4. POST /:id/verify — server recomputes the HMAC signature server-side
//      and only trusts the payment if it matches. Never trust step 2/3
//      alone — the browser can lie, only a verified signature proves it.

// POST /api/payments/razorpay/create-order  { amount }   amount in rupees
router.post('/create-order', async (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Log in to pay' });

  const { amount } = req.body || {};
  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: 'amount must be a positive number (in rupees)' });
  }

  let razorpay;
  try {
    razorpay = getRazorpay();
  } catch (e) {
    return res.status(503).json({ error: e.message });
  }

  const paymentId = 'pay_' + randomUUID().replace(/-/g, '').slice(0, 20);

  try {
    const razorpayOrder = await razorpay.orders.create({
      amount: Math.round(amount * 100), // Razorpay wants paise, not rupees
      currency: 'INR',
      receipt: paymentId,
      notes: { identityKey: req.identityKey },
    });

    const store = readStore();
    store.payments.push({
      id: paymentId,
      ownerKey: req.identityKey,
      amount,
      method: 'razorpay',
      status: 'created',
      razorpayOrderId: razorpayOrder.id,
      razorpayPaymentId: null,
      failureReason: null,
      usedForOrder: null,
      createdAt: new Date().toISOString(),
      confirmedAt: null,
    });
    writeStore(store);

    res.status(201).json({
      paymentId,
      razorpayOrderId: razorpayOrder.id,
      amount,
      currency: 'INR',
      keyId: process.env.RAZORPAY_KEY_ID, // safe to expose — this is the *public* key
    });
  } catch (e) {
    console.error('Razorpay order creation failed:', e.error || e.message || e);
    res.status(502).json({ error: 'Could not create a Razorpay order. Check your API keys in .env and try again.' });
  }
});

// POST /api/payments/razorpay/verify
// { paymentId, razorpay_order_id, razorpay_payment_id, razorpay_signature }
router.post('/verify', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Log in to pay' });

  const { paymentId, razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
  if (!paymentId || !razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return res.status(400).json({
      error: 'paymentId, razorpay_order_id, razorpay_payment_id, and razorpay_signature are all required',
    });
  }
  if (!process.env.RAZORPAY_KEY_SECRET) {
    return res.status(503).json({ error: 'Razorpay is not configured on the server.' });
  }

  const store = readStore();
  const payment = store.payments.find((p) => p.id === paymentId);
  if (!payment || payment.ownerKey !== req.identityKey) {
    return res.status(404).json({ error: 'Payment not found' });
  }
  if (payment.razorpayOrderId !== razorpay_order_id) {
    return res.status(400).json({ error: 'That order id does not belong to this payment' });
  }
  if (payment.status === 'succeeded') {
    return res.json(payment); // already verified — safe to call twice
  }

  const expected = crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(`${razorpay_order_id}|${razorpay_payment_id}`)
    .digest('hex');

  const expectedBuf = Buffer.from(expected);
  const givenBuf = Buffer.from(String(razorpay_signature));
  const valid = expectedBuf.length === givenBuf.length && crypto.timingSafeEqual(expectedBuf, givenBuf);

  if (!valid) {
    payment.status = 'failed';
    payment.failureReason = 'signature_mismatch';
    payment.confirmedAt = new Date().toISOString();
    writeStore(store);
    return res.status(400).json({ error: 'Payment signature verification failed', payment });
  }

  payment.status = 'succeeded';
  payment.razorpayPaymentId = razorpay_payment_id;
  payment.confirmedAt = new Date().toISOString();
  writeStore(store);
  res.json(payment);
});

// POST /api/payments/razorpay/webhook
// Server-to-server notification from Razorpay — catches the ~3-5% of
// payments where the customer closes the tab before the browser-side
// /verify call ever fires. Register this URL (must be HTTPS in production)
// in the Razorpay dashboard under Settings → Webhooks, subscribe to
// "payment.captured", and put the secret it gives you in
// RAZORPAY_WEBHOOK_SECRET. Verification uses the raw request body, which
// server.js captures into req.rawBody via express.json()'s verify option.
router.post('/webhook', (req, res) => {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) return res.status(503).json({ error: 'RAZORPAY_WEBHOOK_SECRET is not configured' });
  if (!req.rawBody) return res.status(500).json({ error: 'Raw body was not captured — check server.js' });

  const signature = req.headers['x-razorpay-signature'];
  const expected = crypto.createHmac('sha256', secret).update(req.rawBody).digest('hex');
  if (!signature || expected !== signature) {
    return res.status(400).json({ error: 'Invalid webhook signature' });
  }

  const event = req.body;
  if (event && event.event === 'payment.captured') {
    const entity = event.payload && event.payload.payment && event.payload.payment.entity;
    if (entity) {
      const store = readStore();
      const payment = store.payments.find((p) => p.razorpayOrderId === entity.order_id);
      // Idempotent on purpose — Razorpay retries webhooks on any non-200,
      // so this handler will get called more than once for the same event.
      if (payment && payment.status !== 'succeeded') {
        payment.status = 'succeeded';
        payment.razorpayPaymentId = entity.id;
        payment.confirmedAt = new Date().toISOString();
        writeStore(store);
      }
    }
  }

  if (event && event.event === 'qr_code.credited') {
    // Fired when a customer pays a UPI QR code (see routes/upi-qr.js).
    // Faster and more reliable than polling — catches the case where the
    // customer pays and closes the tab before the frontend's next poll.
    const qrEntity = event.payload && event.payload.qr_code && event.payload.qr_code.entity;
    const paymentEntity = event.payload && event.payload.payment && event.payload.payment.entity;
    if (qrEntity) {
      const store = readStore();
      const payment = store.payments.find((p) => p.qrCodeId === qrEntity.id);
      if (payment && payment.status !== 'succeeded') {
        payment.status = 'succeeded';
        payment.razorpayPaymentId = paymentEntity ? paymentEntity.id : null;
        payment.confirmedAt = new Date().toISOString();
        writeStore(store);
      }
    }
  }

  res.json({ ok: true });
});

module.exports = router;
