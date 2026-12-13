const express = require('express');
const { readStore } = require('../db/database');

const router = express.Router();

// GET /api/products
// Query: lane, vendorId, sort=price-asc|price-desc|newest, q
router.get('/', (req, res) => {
  const store = readStore();
  const approvedVendorIds = new Set(
    (store.vendors || []).filter((v) => v.status === 'approved').map((v) => v.id)
  );

  let list = (store.products || []).filter(
    (p) =>
      (p.status === 'active' || !p.status) &&
      (!p.vendorId || approvedVendorIds.has(p.vendorId))
  );

  const { lane, vendorId, sort, q } = req.query;
  if (lane) list = list.filter((p) => p.lane === lane);
  if (vendorId) list = list.filter((p) => p.vendorId === vendorId);
  if (q) {
    const term = String(q).toLowerCase();
    list = list.filter(
      (p) =>
        p.name.toLowerCase().includes(term) ||
        (p.sku && p.sku.toLowerCase().includes(term))
    );
  }

  if (sort === 'price-asc') list = [...list].sort((a, b) => a.price - b.price);
  if (sort === 'price-desc') list = [...list].sort((a, b) => b.price - a.price);
  if (sort === 'newest') {
    list = [...list].sort(
      (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)
    );
  }

  list = list.map((p) => {
    const vendor = (store.vendors || []).find((v) => v.id === p.vendorId);
    return {
      ...p,
      vendorName: vendor?.storeName || null,
      vendorSlug: vendor?.slug || null,
    };
  });

  res.json(list);
});

// GET /api/products/:id
router.get('/:id', (req, res) => {
  const store = readStore();
  const product = store.products.find((p) => p.id === req.params.id);
  if (!product) return res.status(404).json({ error: 'Product not found' });
  if (product.status && product.status !== 'active') {
    return res.status(404).json({ error: 'Product not found' });
  }

  const vendor = (store.vendors || []).find((v) => v.id === product.vendorId);
  if (product.vendorId && (!vendor || vendor.status !== 'approved')) {
    return res.status(404).json({ error: 'Product not found' });
  }

  res.json({
    ...product,
    vendorName: vendor?.storeName || null,
    vendorSlug: vendor?.slug || null,
  });
});

module.exports = router;
