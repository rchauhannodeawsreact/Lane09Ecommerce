const express = require('express');
const { randomUUID } = require('crypto');
const { readStore, writeStore } = require('../db/database');
const { hashPassword } = require('../db/auth-utils');
const { requireAdmin } = require('../middleware/requireRole');
const { computeVendorBalance, publicPayout } = require('../db/payouts');

const router = express.Router();
router.use(requireAdmin);

// ─── Dashboard ───────────────────────────────────────────────────────────────
router.get('/dashboard', (req, res) => {
  const store = readStore();
  const products = store.products || [];
  const orders = store.orders || [];
  const users = store.users || [];
  const vendors = store.vendors || [];

  const revenue = orders.reduce((s, o) => s + (o.total || 0), 0);
  const platformFees = orders.reduce((s, o) => {
    return s + (o.items || []).reduce((is, item) => {
      const vendor = vendors.find((v) => v.id === item.vendorId);
      const rate = vendor ? vendor.commissionRate : (store.settings?.defaultCommissionRate || 0.12);
      return is + Math.round((item.lineTotal || 0) * rate);
    }, 0);
  }, 0);

  const recentOrders = [...orders]
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 8);

  res.json({
    stats: {
      products: products.length,
      activeProducts: products.filter((p) => p.status === 'active').length,
      orders: orders.length,
      revenue,
      platformFees,
      customers: users.filter((u) => u.role === 'customer').length,
      vendors: vendors.length,
      pendingVendors: vendors.filter((v) => v.status === 'pending').length,
      draftVendors: vendors.filter((v) => v.status === 'draft').length,
      users: users.length,
    },
    recentOrders,
    pendingVendors: vendors.filter((v) => v.status === 'pending'),
  });
});

// ─── Users ───────────────────────────────────────────────────────────────────
router.get('/users', (req, res) => {
  const store = readStore();
  const role = req.query.role;
  let list = (store.users || []).map((u) => ({
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role || 'customer',
    status: u.status || 'active',
    createdAt: u.createdAt,
  }));
  if (role) list = list.filter((u) => u.role === role);
  list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.json(list);
});

router.patch('/users/:id', (req, res) => {
  const store = readStore();
  const user = store.users.find((u) => u.id === req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found' });

  const { role, status, name } = req.body || {};
  if (role && ['customer', 'vendor', 'admin'].includes(role)) user.role = role;
  if (status && ['active', 'suspended'].includes(status)) user.status = status;
  if (typeof name === 'string' && name.trim()) user.name = name.trim();

  writeStore(store);
  res.json({
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    status: user.status,
    createdAt: user.createdAt,
  });
});

// ─── Vendors ─────────────────────────────────────────────────────────────────
router.get('/vendors', (req, res) => {
  const store = readStore();
  const status = req.query.status;
  let list = (store.vendors || []).map((v) => {
    const user = store.users.find((u) => u.id === v.userId);
    const productCount = (store.products || []).filter((p) => p.vendorId === v.id).length;
    const orderItems = (store.orders || []).flatMap((o) =>
      (o.items || []).filter((i) => i.vendorId === v.id)
    );
    const sales = orderItems.reduce((s, i) => s + (i.lineTotal || 0), 0);
    const { bank, ...rest } = v;
    return {
      ...rest,
      bank: bank
        ? { accountName: bank.accountName, accountLast4: bank.accountLast4, ifsc: bank.ifsc }
        : null,
      ownerEmail: user?.email || null,
      ownerName: user?.name || null,
      productCount,
      sales,
    };
  });
  if (status) list = list.filter((v) => v.status === status);
  list.sort((a, b) => new Date(b.submittedAt || b.createdAt) - new Date(a.submittedAt || a.createdAt));
  res.json(list);
});

router.get('/vendors/:id', (req, res) => {
  const store = readStore();
  const vendor = store.vendors.find((v) => v.id === req.params.id);
  if (!vendor) return res.status(404).json({ error: 'Vendor not found' });
  const user = store.users.find((u) => u.id === vendor.userId);
  const { bank, ...rest } = vendor;
  res.json({
    ...rest,
    bank: bank
      ? { accountName: bank.accountName, accountLast4: bank.accountLast4, ifsc: bank.ifsc }
      : null,
    ownerEmail: user?.email || null,
    ownerName: user?.name || null,
  });
});

router.post('/vendors', (req, res) => {
  const { email, password, name, storeName, description, commissionRate } = req.body || {};
  if (!email || !password || !storeName) {
    return res.status(400).json({ error: 'email, password, and storeName are required' });
  }

  const store = readStore();
  if (store.users.find((u) => u.email.toLowerCase() === email.toLowerCase())) {
    return res.status(409).json({ error: 'Email already registered' });
  }

  const { hash, salt } = hashPassword(password);
  const userId = randomUUID();
  const vendorId = randomUUID();
  const slug = String(storeName)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || vendorId.slice(0, 8);

  const user = {
    id: userId,
    email: email.toLowerCase().trim(),
    name: (name || storeName).trim(),
    role: 'vendor',
    passwordHash: hash,
    passwordSalt: salt,
    status: 'active',
    addresses: [],
    createdAt: new Date().toISOString(),
  };

  const vendor = {
    id: vendorId,
    userId,
    storeName: storeName.trim(),
    slug,
    description: (description || '').trim(),
    contactPhone: '',
    businessType: 'brand',
    address: { line1: '', line2: '', city: '', state: '', pincode: '', country: 'IN' },
    categories: [],
    bank: { accountName: '', accountLast4: '', ifsc: '' },
    status: 'approved',
    onboardingStep: 'complete',
    onboardingCompletedAt: new Date().toISOString(),
    submittedAt: new Date().toISOString(),
    reviewNotes: null,
    rejectionReason: null,
    commissionRate:
      typeof commissionRate === 'number'
        ? commissionRate
        : store.settings?.defaultCommissionRate || 0.12,
    createdAt: new Date().toISOString(),
  };

  store.users.push(user);
  store.vendors.push(vendor);
  writeStore(store);

  res.status(201).json({ vendor, user: { id: user.id, email: user.email, name: user.name, role: user.role } });
});

router.patch('/vendors/:id', (req, res) => {
  const store = readStore();
  const vendor = store.vendors.find((v) => v.id === req.params.id);
  if (!vendor) return res.status(404).json({ error: 'Vendor not found' });

  const {
    status, storeName, description, commissionRate, slug,
    reviewNotes, rejectionReason,
  } = req.body || {};

  if (status && ['draft', 'pending', 'approved', 'suspended', 'rejected'].includes(status)) {
    vendor.status = status;
    if (status === 'approved') {
      vendor.onboardingStep = 'complete';
      vendor.onboardingCompletedAt = vendor.onboardingCompletedAt || new Date().toISOString();
      vendor.rejectionReason = null;
    }
    if (status === 'rejected') {
      vendor.rejectionReason =
        typeof rejectionReason === 'string' && rejectionReason.trim()
          ? rejectionReason.trim()
          : vendor.rejectionReason || 'Application did not meet requirements';
    }
  }
  if (typeof storeName === 'string' && storeName.trim()) vendor.storeName = storeName.trim();
  if (typeof description === 'string') vendor.description = description.trim();
  if (typeof commissionRate === 'number' && commissionRate >= 0 && commissionRate <= 1) {
    vendor.commissionRate = commissionRate;
  }
  if (typeof slug === 'string' && slug.trim()) {
    vendor.slug = slug.trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
  }
  if (typeof reviewNotes === 'string') vendor.reviewNotes = reviewNotes.trim();
  if (typeof rejectionReason === 'string' && status !== 'approved') {
    vendor.rejectionReason = rejectionReason.trim();
  }

  writeStore(store);
  const { bank, ...rest } = vendor;
  res.json({
    ...rest,
    bank: bank
      ? { accountName: bank.accountName, accountLast4: bank.accountLast4, ifsc: bank.ifsc }
      : null,
  });
});

// ─── Products (admin) ────────────────────────────────────────────────────────
router.get('/products', (req, res) => {
  const store = readStore();
  const { vendorId, status, q } = req.query;
  let list = [...(store.products || [])];

  if (vendorId) list = list.filter((p) => p.vendorId === vendorId);
  if (status) list = list.filter((p) => p.status === status);
  if (q) {
    const term = String(q).toLowerCase();
    list = list.filter(
      (p) =>
        p.name.toLowerCase().includes(term) ||
        (p.sku && p.sku.toLowerCase().includes(term))
    );
  }

  list = list.map((p) => {
    const vendor = store.vendors.find((v) => v.id === p.vendorId);
    return { ...p, vendorName: vendor?.storeName || null };
  });

  list.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  res.json(list);
});

router.post('/products', (req, res) => {
  const {
    name, sku, price, was, lane, laneName, vendorId, sizes, flag, status,
  } = req.body || {};

  if (!name || price == null || !vendorId) {
    return res.status(400).json({ error: 'name, price, and vendorId are required' });
  }

  const store = readStore();
  const vendor = store.vendors.find((v) => v.id === vendorId);
  if (!vendor) return res.status(400).json({ error: 'Invalid vendorId' });

  const category = (store.categories || []).find((c) => c.id === lane);
  const product = {
    id: randomUUID(),
    vendorId,
    lane: lane || 'l1',
    laneName: laneName || category?.name || 'General',
    name: String(name).trim(),
    sku: sku ? String(sku).trim() : `LN-${Date.now().toString(36).toUpperCase()}`,
    price: Number(price),
    was: was != null ? Number(was) : null,
    flag: flag || null,
    status: status && ['active', 'draft', 'archived'].includes(status) ? status : 'active',
    sizes: Array.isArray(sizes) && sizes.length
      ? sizes.map((s) => ({ size: String(s.size), stock: Number(s.stock) || 0 }))
      : [{ size: 'OS', stock: 0 }],
    createdAt: new Date().toISOString(),
  };

  store.products.push(product);
  writeStore(store);
  res.status(201).json(product);
});

router.patch('/products/:id', (req, res) => {
  const store = readStore();
  const product = store.products.find((p) => p.id === req.params.id);
  if (!product) return res.status(404).json({ error: 'Product not found' });

  const allowed = [
    'name', 'sku', 'price', 'was', 'lane', 'laneName', 'vendorId',
    'sizes', 'flag', 'status',
  ];
  for (const key of allowed) {
    if (req.body[key] === undefined) continue;
    if (key === 'price' || key === 'was') {
      product[key] = req.body[key] == null ? null : Number(req.body[key]);
    } else if (key === 'sizes' && Array.isArray(req.body.sizes)) {
      product.sizes = req.body.sizes.map((s) => ({
        size: String(s.size),
        stock: Number(s.stock) || 0,
      }));
    } else if (key === 'status') {
      if (['active', 'draft', 'archived'].includes(req.body.status)) {
        product.status = req.body.status;
      }
    } else if (key === 'vendorId') {
      const v = store.vendors.find((x) => x.id === req.body.vendorId);
      if (v) product.vendorId = req.body.vendorId;
    } else {
      product[key] = req.body[key];
    }
  }

  writeStore(store);
  res.json(product);
});

router.delete('/products/:id', (req, res) => {
  const store = readStore();
  const idx = store.products.findIndex((p) => p.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Product not found' });
  const [removed] = store.products.splice(idx, 1);
  writeStore(store);
  res.json({ ok: true, removed });
});

// ─── Orders (admin) ──────────────────────────────────────────────────────────
router.get('/orders', (req, res) => {
  const store = readStore();
  const { status, q } = req.query;
  let list = [...(store.orders || [])];

  if (status) list = list.filter((o) => o.status === status);
  if (q) {
    const term = String(q).toLowerCase();
    list = list.filter(
      (o) =>
        o.id.toLowerCase().includes(term) ||
        (o.shippingAddress?.email || '').toLowerCase().includes(term) ||
        (o.shippingAddress?.name || '').toLowerCase().includes(term)
    );
  }

  list = list.map((o) => {
    const user = store.users.find((u) => u.id === o.userId);
    return {
      ...o,
      customerName: user?.name || o.shippingAddress?.name || null,
      customerEmail: user?.email || o.shippingAddress?.email || null,
    };
  });

  list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.json(list);
});

router.get('/orders/:id', (req, res) => {
  const store = readStore();
  const order = store.orders.find((o) => o.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  const user = store.users.find((u) => u.id === order.userId);
  res.json({
    ...order,
    customerName: user?.name || null,
    customerEmail: user?.email || null,
  });
});

router.patch('/orders/:id', (req, res) => {
  const store = readStore();
  const order = store.orders.find((o) => o.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });

  const { status } = req.body || {};
  const allowed = [
    'placed', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded',
  ];
  if (status && allowed.includes(status)) {
    order.status = status;
    order.updatedAt = new Date().toISOString();
  }

  writeStore(store);
  res.json(order);
});

// ─── Categories ──────────────────────────────────────────────────────────────
router.get('/categories', (req, res) => {
  const store = readStore();
  const list = [...(store.categories || [])].sort((a, b) => (a.sort || 0) - (b.sort || 0));
  res.json(list);
});

router.post('/categories', (req, res) => {
  const { name, slug, sort } = req.body || {};
  if (!name) return res.status(400).json({ error: 'name is required' });

  const store = readStore();
  const id = randomUUID();
  const cat = {
    id,
    name: String(name).trim(),
    slug: (slug || name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
    sort: typeof sort === 'number' ? sort : (store.categories?.length || 0) + 1,
  };
  if (!store.categories) store.categories = [];
  store.categories.push(cat);
  writeStore(store);
  res.status(201).json(cat);
});

router.patch('/categories/:id', (req, res) => {
  const store = readStore();
  const cat = (store.categories || []).find((c) => c.id === req.params.id);
  if (!cat) return res.status(404).json({ error: 'Category not found' });

  if (req.body.name) cat.name = String(req.body.name).trim();
  if (req.body.slug) cat.slug = String(req.body.slug).toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (typeof req.body.sort === 'number') cat.sort = req.body.sort;

  writeStore(store);
  res.json(cat);
});

router.delete('/categories/:id', (req, res) => {
  const store = readStore();
  const idx = (store.categories || []).findIndex((c) => c.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Category not found' });
  store.categories.splice(idx, 1);
  writeStore(store);
  res.json({ ok: true });
});

// ─── Payouts ─────────────────────────────────────────────────────────────────
router.get('/payouts', (req, res) => {
  const store = readStore();
  const { status, vendorId } = req.query;
  let list = [...(store.payouts || [])];
  if (status) list = list.filter((p) => p.status === status);
  if (vendorId) list = list.filter((p) => p.vendorId === vendorId);

  list = list.map((p) => {
    const vendor = (store.vendors || []).find((v) => v.id === p.vendorId);
    return {
      ...publicPayout(p),
      vendorName: vendor?.storeName || null,
    };
  });
  list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.json(list);
});

router.get('/payouts/summary', (req, res) => {
  const store = readStore();
  const payouts = store.payouts || [];
  const byStatus = {};
  let totalPaid = 0;
  let totalRequested = 0;
  for (const p of payouts) {
    byStatus[p.status] = (byStatus[p.status] || 0) + 1;
    if (p.status === 'paid') totalPaid += p.amount || 0;
    if (['requested', 'approved', 'processing'].includes(p.status)) {
      totalRequested += p.amount || 0;
    }
  }

  // Outstanding available across approved vendors
  let totalAvailable = 0;
  for (const v of store.vendors || []) {
    if (v.status !== 'approved') continue;
    totalAvailable += computeVendorBalance(store, v).available;
  }

  res.json({ byStatus, totalPaid, totalRequested, totalAvailable, count: payouts.length });
});

router.get('/vendors/:id/balance', (req, res) => {
  const store = readStore();
  const vendor = (store.vendors || []).find((v) => v.id === req.params.id);
  if (!vendor) return res.status(404).json({ error: 'Vendor not found' });
  const balance = computeVendorBalance(store, vendor);
  const { lines, ...summary } = balance;
  res.json(summary);
});

router.post('/payouts', (req, res) => {
  // Admin creates a payout for a vendor (or records a manual payment)
  const store = readStore();
  const { vendorId, amount, note, status: initialStatus } = req.body || {};
  if (!vendorId) return res.status(400).json({ error: 'vendorId is required' });
  const vendor = (store.vendors || []).find((v) => v.id === vendorId);
  if (!vendor) return res.status(404).json({ error: 'Vendor not found' });
  if (vendor.status !== 'approved') {
    return res.status(400).json({ error: 'Vendor is not approved' });
  }

  const balance = computeVendorBalance(store, vendor);
  let amt = amount != null ? Number(amount) : balance.available;
  if (!Number.isFinite(amt) || amt <= 0) {
    return res.status(400).json({ error: 'amount must be a positive number' });
  }
  amt = Math.round(amt);
  if (amt > balance.available) {
    return res.status(400).json({ error: 'amount exceeds available balance', available: balance.available });
  }

  const st = ['requested', 'approved', 'paid'].includes(initialStatus) ? initialStatus : 'approved';
  if (!store.payouts) store.payouts = [];
  const now = new Date().toISOString();
  const payout = {
    id: randomUUID(),
    vendorId,
    amount: amt,
    status: st,
    method: 'manual',
    bankSnapshot: vendor.bank
      ? {
          accountName: vendor.bank.accountName,
          accountLast4: vendor.bank.accountLast4,
          ifsc: vendor.bank.ifsc,
        }
      : null,
    note: typeof note === 'string' ? note.trim() : null,
    adminNote: null,
    orderIds: balance.orderIds,
    requestedAt: now,
    processedAt: st !== 'requested' ? now : null,
    paidAt: st === 'paid' ? now : null,
    createdAt: now,
  };
  store.payouts.push(payout);
  writeStore(store);
  res.status(201).json({
    ...publicPayout(payout),
    vendorName: vendor.storeName,
  });
});

router.patch('/payouts/:id', (req, res) => {
  const store = readStore();
  const payout = (store.payouts || []).find((p) => p.id === req.params.id);
  if (!payout) return res.status(404).json({ error: 'Payout not found' });

  const { status, adminNote, method } = req.body || {};
  const allowed = ['requested', 'approved', 'processing', 'paid', 'rejected', 'failed'];
  if (status && allowed.includes(status)) {
    // Do not allow manual jump to paid if already on razorpayx processing — use webhook/sync
    if (
      status === 'paid' &&
      payout.method === 'razorpayx' &&
      payout.razorpayPayoutId &&
      payout.status === 'processing' &&
      req.body?.force !== true
    ) {
      return res.status(400).json({
        error:
          'This payout is on RazorpayX. Wait for the webhook or POST /api/payouts/razorpayx/sync/:id. Pass force:true to override.',
      });
    }
    payout.status = status;
    payout.processedAt = new Date().toISOString();
    if (status === 'paid') payout.paidAt = new Date().toISOString();
    if (status === 'rejected' || status === 'failed') {
      payout.paidAt = null;
    }
  }
  if (typeof adminNote === 'string') payout.adminNote = adminNote.trim();
  if (method === 'manual' || method === 'razorpayx') payout.method = method;

  writeStore(store);
  const vendor = (store.vendors || []).find((v) => v.id === payout.vendorId);
  res.json({
    ...publicPayout(payout),
    vendorName: vendor?.storeName || null,
  });
});

// POST /api/admin/payouts/:id/disburse — proxy to RazorpayX disburse
router.post('/payouts/:id/disburse', async (req, res) => {
  try {
    const { disbursePayoutRecord } = require('./razorpayx');
    const store = readStore();
    const payout = (store.payouts || []).find((p) => p.id === req.params.id);
    if (!payout) return res.status(404).json({ error: 'Payout not found' });
    if (payout.status === 'requested') {
      payout.status = 'approved';
      payout.processedAt = new Date().toISOString();
      writeStore(store);
    }
    const mode = req.body?.mode === 'NEFT' || req.body?.mode === 'RTGS' ? req.body.mode : 'IMPS';
    const updated = await disbursePayoutRecord(store, payout, { mode });
    const vendor = (store.vendors || []).find((v) => v.id === updated.vendorId);
    res.json({ ...publicPayout(updated), vendorName: vendor?.storeName || null });
  } catch (err) {
    console.error(err);
    const status =
      err.code === 'RAZORPAYX_NOT_CONFIGURED' || err.code === 'RAZORPAY_NOT_CONFIGURED'
        ? 503
        : err.code === 'BANK_INCOMPLETE'
          ? 400
          : 500;
    res.status(status).json({ error: err.message, code: err.code, details: err.data });
  }
});

// ─── Settings ────────────────────────────────────────────────────────────────
router.get('/settings', (req, res) => {
  const store = readStore();
  res.json(store.settings || {});
});

router.patch('/settings', (req, res) => {
  const store = readStore();
  if (!store.settings) store.settings = {};
  const allowed = [
    'platformName', 'defaultCommissionRate', 'currency',
    'freeShippingThreshold', 'shippingFlatFee',
    'minPayoutAmount', 'payoutEligibleStatuses',
  ];
  for (const key of allowed) {
    if (req.body[key] !== undefined) store.settings[key] = req.body[key];
  }
  writeStore(store);
  res.json(store.settings);
});

module.exports = router;
