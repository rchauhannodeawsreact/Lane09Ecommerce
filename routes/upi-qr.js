const express = require('express');
const { randomUUID } = require('crypto');
const { readStore, writeStore } = require('../db/database');
const { getRazorpay } = require('../db/razorpay-client');

const router = express.Router();

// Real Razorpay UPI QR Codes API — generates an actual scannable UPI QR
// that the customer pays with any UPI app (PhonePe, GPay, Paytm, their
// bank's app, etc.) without ever leaving the page or opening Razorpay's
// checkout modal. NOTE: this is an "on-demand" Razorpay feature — some
// accounts need to request activation from Razorpay support before
// qrCode.create() will succeed. See README.md.
//
// Flow:
//   1. POST /create — server creates a single-use, fixed-amount QR code
//      via Razorpay, returns the image to render.
//   2. Customer scans with their own UPI app and pays.
//   3. Two ways this gets picked up:
//        a) GET /:paymentId/status — the frontend polls this every few
//           seconds; it asks Razorpay for the QR code's current state.
//        b) The "qr_code.credited" webhook (see routes/razorpay.js) fires
//           the moment Razorpay sees the payment — faster and doesn't
//           depend on the customer's tab staying open to poll.

const MIN_CLOSE_BY_SECONDS = 15 * 60; // Razorpay requires close_by >= 15 minutes out

// POST /api/payments/upi-qr/create  { amount }   amount in rupees
router.post('/create', async (req, res) => {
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
  const closeBy = Math.floor(Date.now() / 1000) + MIN_CLOSE_BY_SECONDS;

  try {
    const qr = await razorpay.qrCode.create({
      type: 'upi_qr',
      name: 'Lane Nine',
      usage: 'single_use',
      fixed_amount: true,
      payment_amount: Math.round(amount * 100), // paise
      description: 'Lane Nine order payment',
      close_by: closeBy,
      notes: { paymentId, identityKey: req.identityKey },
    });

    const store = readStore();
    store.payments.push({
      id: paymentId,
      ownerKey: req.identityKey,
      amount,
      method: 'upi_qr',
      status: 'created',
      qrCodeId: qr.id,
      qrImageUrl: qr.image_url,
      razorpayPaymentId: null,
      failureReason: null,
      usedForOrder: null,
      createdAt: new Date().toISOString(),
      confirmedAt: null,
      expiresAt: new Date(closeBy * 1000).toISOString(),
    });
    writeStore(store);

    res.status(201).json({
      paymentId,
      qrCodeId: qr.id,
      imageUrl: qr.image_url,
      amount,
      expiresAt: new Date(closeBy * 1000).toISOString(),
    });
  } catch (e) {
    console.error('Razorpay QR code creation failed:', e.error || e.message || e);
    const hint = (e.error && e.error.description) || '';
    res.status(502).json({
      error: `Could not create a UPI QR code.${hint ? ' ' + hint : ''} If this is a fresh Razorpay account, QR Codes may need to be activated by Razorpay support first — see README.md.`,
    });
  }
});

// GET /api/payments/upi-qr/:paymentId/status — poll for whether it's been paid yet
router.get('/:paymentId/status', async (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Log in to check payment status' });

  const store = readStore();
  const payment = store.payments.find((p) => p.id === req.params.paymentId);
  if (!payment || payment.ownerKey !== req.identityKey) {
    return res.status(404).json({ error: 'Payment not found' });
  }
  if (payment.method !== 'upi_qr') {
    return res.status(400).json({ error: 'Not a UPI QR payment' });
  }
  if (payment.status === 'succeeded' || payment.status === 'failed') {
    return res.json(payment); // already resolved (maybe by the webhook)
  }

  let razorpay;
  try {
    razorpay = getRazorpay();
  } catch (e) {
    return res.status(503).json({ error: e.message });
  }

  try {
    const qr = await razorpay.qrCode.fetch(payment.qrCodeId);
    const expectedPaise = Math.round(payment.amount * 100);

    if (qr.payments_amount_received >= expectedPaise) {
      const payments = await razorpay.qrCode.fetchAllPayments(payment.qrCodeId);
      const captured = payments.items && payments.items.find((p) => p.status === 'captured');
      payment.status = 'succeeded';
      payment.razorpayPaymentId = captured ? captured.id : null;
      payment.confirmedAt = new Date().toISOString();
      writeStore(store);
      try { await razorpay.qrCode.close(payment.qrCodeId); } catch (e) { /* best-effort */ }
    } else if (qr.status === 'closed') {
      payment.status = 'failed';
      payment.failureReason = 'expired';
      payment.confirmedAt = new Date().toISOString();
      writeStore(store);
    }
    // else: still active and unpaid — nothing to update, keep polling

    res.json(payment);
  } catch (e) {
    console.error('Razorpay QR status check failed:', e.error || e.message || e);
    res.status(502).json({ error: 'Could not check payment status. Try again.' });
  }
});

module.exports = router;
