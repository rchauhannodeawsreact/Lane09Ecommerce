const express = require('express');
const { randomUUID } = require('crypto');
const { readStore, writeStore } = require('../db/database');
const { computeTotals, PROMO_CODES } = require('../db/pricing');

const router = express.Router();

function getOrCreateCart(store, sessionId) {
  if (!store.carts[sessionId]) {
    store.carts[sessionId] = { items: [], promo: null };
  }
  return store.carts[sessionId];
}

// GET /api/cart  — current session's cart with computed totals
router.get('/', (req, res) => {
  const store = readStore();
  const cart = getOrCreateCart(store, req.identityKey);
  res.json(computeTotals(store, cart));
});

// POST /api/cart/items  { productId, size, qty }
router.post('/items', (req, res) => {
  const { productId, size, qty } = req.body || {};
  const quantity = Number.isInteger(qty) && qty > 0 ? qty : 1;

  if (!productId || !size) {
    return res.status(400).json({ error: 'productId and size are required' });
  }

  const store = readStore();
  const product = store.products.find((p) => p.id === productId);
  if (!product) return res.status(404).json({ error: 'Product not found' });

  const sizeEntry = product.sizes.find((s) => s.size === size);
  if (!sizeEntry) return res.status(400).json({ error: `Invalid size "${size}" for this product` });
  if (sizeEntry.stock <= 0) return res.status(409).json({ error: 'That size is out of stock' });

  const cart = getOrCreateCart(store, req.identityKey);
  const existing = cart.items.find((i) => i.productId === productId && i.size === size);
  if (existing) {
    existing.qty += quantity;
  } else {
    cart.items.push({ id: randomUUID(), productId, size, qty: quantity });
  }

  writeStore(store);
  res.status(201).json(computeTotals(store, cart));
});

// PATCH /api/cart/items/:itemId  { qty }
router.patch('/items/:itemId', (req, res) => {
  const { qty } = req.body || {};
  if (!Number.isInteger(qty)) return res.status(400).json({ error: 'qty must be an integer' });

  const store = readStore();
  const cart = getOrCreateCart(store, req.identityKey);
  const item = cart.items.find((i) => i.id === req.params.itemId);
  if (!item) return res.status(404).json({ error: 'Item not found in cart' });

  if (qty <= 0) {
    cart.items = cart.items.filter((i) => i.id !== req.params.itemId);
  } else {
    item.qty = qty;
  }

  writeStore(store);
  res.json(computeTotals(store, cart));
});

// DELETE /api/cart/items/:itemId
router.delete('/items/:itemId', (req, res) => {
  const store = readStore();
  const cart = getOrCreateCart(store, req.identityKey);
  cart.items = cart.items.filter((i) => i.id !== req.params.itemId);
  writeStore(store);
  res.json(computeTotals(store, cart));
});

// POST /api/cart/promo  { code }
router.post('/promo', (req, res) => {
  const code = String((req.body || {}).code || '').toUpperCase();
  if (!PROMO_CODES[code]) return res.status(400).json({ error: 'Invalid promo code' });

  const store = readStore();
  const cart = getOrCreateCart(store, req.identityKey);
  cart.promo = code;
  writeStore(store);
  res.json(computeTotals(store, cart));
});

// DELETE /api/cart/promo
router.delete('/promo', (req, res) => {
  const store = readStore();
  const cart = getOrCreateCart(store, req.identityKey);
  cart.promo = null;
  writeStore(store);
  res.json(computeTotals(store, cart));
});

module.exports = router;
