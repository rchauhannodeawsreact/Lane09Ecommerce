const express = require('express');
const { readStore, writeStore } = require('../db/database');
const { computeTotals } = require('../db/pricing');

const router = express.Router();

function makeOrderId() {
  return 'LN-' + Math.floor(1000 + Math.random() * 9000);
}

const VALID_PAYMENT_METHODS = ['razorpay', 'upi_qr', 'cod'];
const AMOUNT_TOLERANCE = 1; // rupee rounding slack between quoted total and confirmed payment

// POST /api/orders/checkout  { addressId?, address?, paymentId }
// Requires login — a guest cart must be attached to an account first
// (signup/login automatically merges any existing guest cart, see routes/auth.js).
// paymentId must reference a payment record (see routes/razorpay.js and
// routes/payments.js) that is already status:"succeeded" and was created
// for this same cart total — checkout does not accept a raw payment method
// string, it accepts proof that payment already happened.
router.post('/checkout', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Log in to check out' });

  const { addressId, address, paymentId } = req.body || {};
  if (!paymentId) return res.status(400).json({ error: 'paymentId is required — confirm a payment intent first' });

  let shippingAddress = null;
  if (addressId) {
    shippingAddress = req.user.addresses.find((a) => a.id === addressId);
    if (!shippingAddress) return res.status(400).json({ error: 'Address not found on your account' });
  } else if (address && address.line1 && address.city && address.state && address.pincode && address.phone) {
    shippingAddress = address;
  } else {
    return res.status(400).json({ error: 'A shipping address is required' });
  }

  const store = readStore();
  const identityKey = `user:${req.user.id}`;

  const payment = store.payments.find((p) => p.id === paymentId);
  if (!payment || payment.ownerKey !== identityKey) {
    return res.status(400).json({ error: 'Payment not found' });
  }
  if (payment.status !== 'succeeded') {
    return res.status(402).json({ error: `Payment has not succeeded (status: ${payment.status})` });
  }
  if (payment.usedForOrder) {
    return res.status(409).json({ error: 'This payment has already been applied to an order' });
  }
  if (!VALID_PAYMENT_METHODS.includes(payment.method)) {
    return res.status(400).json({ error: 'Payment record has an unsupported method' });
  }

  const cart = store.carts[identityKey];
  if (!cart || cart.items.length === 0) {
    return res.status(400).json({ error: 'Cart is empty' });
  }

  // Verify stock for every line before committing anything.
  for (const item of cart.items) {
    const product = store.products.find((p) => p.id === item.productId);
    const sizeEntry = product && product.sizes.find((s) => s.size === item.size);
    if (!sizeEntry || sizeEntry.stock < item.qty) {
      return res.status(409).json({
        error: `Not enough stock for ${product ? product.name : item.productId} (size ${item.size})`,
      });
    }
  }

  const totals = computeTotals(store, cart);

  if (Math.abs(totals.total - payment.amount) > AMOUNT_TOLERANCE) {
    return res.status(409).json({
      error: `Payment amount (${payment.amount}) does not match the cart total (${totals.total}) — the cart may have changed since payment was confirmed`,
    });
  }

  // Commit: decrement stock now that we know every line is fulfillable.
  for (const item of cart.items) {
    const product = store.products.find((p) => p.id === item.productId);
    const sizeEntry = product.sizes.find((s) => s.size === item.size);
    sizeEntry.stock -= item.qty;
  }

  const order = {
    id: makeOrderId(),
    userId: req.user.id,
    items: totals.items,
    subtotal: totals.subtotal,
    discount: totals.discount,
    shipping: totals.shipping,
    total: totals.total,
    promo: totals.promo,
    shippingAddress,
    paymentId: payment.id,
    paymentMethod: payment.method,
    paymentDetail: payment.method === 'razorpay' || payment.method === 'upi_qr'
      ? { razorpayPaymentId: payment.razorpayPaymentId }
      : {},
    status: 'placed',
    createdAt: new Date().toISOString(),
  };

  payment.usedForOrder = order.id;
  store.orders.push(order);
  store.carts[identityKey] = { items: [], promo: null };

  writeStore(store);
  res.status(201).json(order);
});

// GET /api/orders — order history for the logged-in user
router.get('/', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Log in to view orders' });
  const store = readStore();
  const orders = store.orders
    .filter((o) => o.userId === req.user.id)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.json(orders);
});

// GET /api/orders/:id
router.get('/:id', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Log in to view orders' });
  const store = readStore();
  const order = store.orders.find((o) => o.id === req.params.id && o.userId === req.user.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  res.json(order);
});

module.exports = router;
