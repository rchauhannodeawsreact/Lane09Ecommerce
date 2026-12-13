const express = require('express');
const { randomUUID } = require('crypto');
const { readStore, writeStore } = require('../db/database');

const router = express.Router();

// Cash on Delivery bypasses the payment gateway entirely — nothing is
// charged now. This just records the choice as a payment entry (same
// shape as a gateway-verified Razorpay payment) so checkout has a single
// consistent thing to reference regardless of how the customer is paying.

// POST /api/payments/cod/create  { amount }
router.post('/cod/create', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Log in to check out' });

  const { amount } = req.body || {};
  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: 'amount must be a positive number' });
  }

  const store = readStore();
  const payment = {
    id: 'pay_' + randomUUID().replace(/-/g, '').slice(0, 20),
    ownerKey: req.identityKey,
    amount,
    method: 'cod',
    status: 'succeeded',
    failureReason: null,
    usedForOrder: null,
    createdAt: new Date().toISOString(),
    confirmedAt: new Date().toISOString(),
  };
  store.payments.push(payment);
  writeStore(store);
  res.status(201).json(payment);
});

// GET /api/payments/:id — generic status lookup, works for cod and razorpay alike
router.get('/:id', (req, res) => {
  const store = readStore();
  const payment = store.payments.find((p) => p.id === req.params.id);
  if (!payment || payment.ownerKey !== req.identityKey) {
    return res.status(404).json({ error: 'Payment not found' });
  }
  res.json(payment);
});

module.exports = router;
