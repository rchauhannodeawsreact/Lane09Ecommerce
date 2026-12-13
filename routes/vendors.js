const express = require('express');
const { randomUUID } = require('crypto');
const { readStore, writeStore } = require('../db/database');
const { hashPassword } = require('../db/auth-utils');
const { requireAuth, requireVendor } = require('../middleware/requireRole');
const { createTokenPair, clientMeta } = require('../db/sessions');

const router = express.Router();

const ONBOARDING_STEPS = ['account', 'store', 'business', 'payout', 'review'];

function slugify(name, fallback) {
  return (
    String(name || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || fallback
  );
}

function publicVendor(v, store) {
  return {
    id: v.id,
    storeName: v.storeName,
    slug: v.slug,
    description: v.description,
    productCount: (store.products || []).filter(
      (p) => p.vendorId === v.id && p.status === 'active'
    ).length,
  };
}

function onboardingPayload(vendor) {
  return {
    id: vendor.id,
    status: vendor.status,
    onboardingStep: vendor.onboardingStep || 'store',
    storeName: vendor.storeName,
    slug: vendor.slug,
    description: vendor.description || '',
    contactPhone: vendor.contactPhone || '',
    businessType: vendor.businessType || '',
    address: vendor.address || {
      line1: '',
      line2: '',
      city: '',
      state: '',
      pincode: '',
      country: 'IN',
    },
    categories: vendor.categories || [],
    bank: {
      accountName: vendor.bank?.accountName || '',
      accountLast4: vendor.bank?.accountLast4 || '',
      ifsc: vendor.bank?.ifsc || '',
      // never expose full account number
    },
    submittedAt: vendor.submittedAt || null,
    onboardingCompletedAt: vendor.onboardingCompletedAt || null,
    reviewNotes: vendor.reviewNotes || null,
    rejectionReason: vendor.rejectionReason || null,
    commissionRate: vendor.commissionRate,
    createdAt: vendor.createdAt,
    steps: ONBOARDING_STEPS,
  };
}

function findVendorForUser(store, userId) {
  return (store.vendors || []).find((v) => v.userId === userId) || null;
}

// ─── Public ─────────────────────────────────────────────────────────────────

router.get('/', (req, res) => {
  const store = readStore();
  const list = (store.vendors || [])
    .filter((v) => v.status === 'approved')
    .map((v) => publicVendor(v, store));
  res.json(list);
});

// Public vendor registration (creates user + pending vendor application)
// POST /api/vendors/register
router.post('/register', (req, res) => {
  const {
    name,
    email,
    password,
    storeName,
    description,
    contactPhone,
    businessType,
  } = req.body || {};

  if (!name || !email || !password || !storeName) {
    return res.status(400).json({
      error: 'name, email, password, and storeName are required',
    });
  }
  if (String(password).length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }

  const store = readStore();
  if (store.users.find((u) => u.email.toLowerCase() === String(email).toLowerCase())) {
    return res.status(409).json({ error: 'An account with that email already exists' });
  }

  const { hash, salt } = hashPassword(password);
  const userId = randomUUID();
  const vendorId = randomUUID();
  const slug = slugify(storeName, vendorId.slice(0, 8));

  const user = {
    id: userId,
    name: String(name).trim(),
    email: String(email).toLowerCase().trim(),
    passwordHash: hash,
    passwordSalt: salt,
    role: 'vendor',
    status: 'active',
    addresses: [],
    createdAt: new Date().toISOString(),
  };

  const vendor = {
    id: vendorId,
    userId,
    storeName: String(storeName).trim(),
    slug,
    description: (description || '').trim(),
    contactPhone: (contactPhone || '').trim(),
    businessType: businessType || 'individual',
    address: { line1: '', line2: '', city: '', state: '', pincode: '', country: 'IN' },
    categories: [],
    bank: { accountName: '', accountLast4: '', ifsc: '' },
    status: 'draft', // still filling onboarding
    onboardingStep: 'store',
    commissionRate: store.settings?.defaultCommissionRate || 0.12,
    submittedAt: null,
    onboardingCompletedAt: null,
    reviewNotes: null,
    rejectionReason: null,
    createdAt: new Date().toISOString(),
  };

  store.users.push(user);
  store.vendors.push(vendor);
  const pair = createTokenPair(store, userId, clientMeta(req));
  writeStore(store);

  const { passwordHash, passwordSalt, ...safeUser } = user;
  res.status(201).json({
    token: pair.accessToken,
    accessToken: pair.accessToken,
    refreshToken: pair.refreshToken,
    expiresAt: pair.expiresAt,
    expiresIn: pair.expiresIn,
    refreshExpiresAt: pair.refreshExpiresAt,
    refreshExpiresIn: pair.refreshExpiresIn,
    tokenType: 'Bearer',
    user: safeUser,
    vendor: onboardingPayload(vendor),
    message: 'Account created. Complete onboarding to submit for review.',
  });
});

// Logged-in customer applies to become a vendor
router.post('/apply', requireAuth, (req, res) => {
  const store = readStore();
  if (req.user.role === 'admin') {
    return res.status(400).json({ error: 'Admins cannot apply as vendors' });
  }
  if (findVendorForUser(store, req.user.id)) {
    return res.status(409).json({ error: 'Vendor application already exists' });
  }

  const { storeName, description, contactPhone, businessType } = req.body || {};
  if (!storeName) return res.status(400).json({ error: 'storeName is required' });

  const vendorId = randomUUID();
  const vendor = {
    id: vendorId,
    userId: req.user.id,
    storeName: String(storeName).trim(),
    slug: slugify(storeName, vendorId.slice(0, 8)),
    description: (description || '').trim(),
    contactPhone: (contactPhone || '').trim(),
    businessType: businessType || 'individual',
    address: { line1: '', line2: '', city: '', state: '', pincode: '', country: 'IN' },
    categories: [],
    bank: { accountName: '', accountLast4: '', ifsc: '' },
    status: 'draft',
    onboardingStep: 'store',
    commissionRate: store.settings?.defaultCommissionRate || 0.12,
    submittedAt: null,
    onboardingCompletedAt: null,
    reviewNotes: null,
    rejectionReason: null,
    createdAt: new Date().toISOString(),
  };

  const user = store.users.find((u) => u.id === req.user.id);
  if (user) user.role = 'vendor';

  store.vendors.push(vendor);
  writeStore(store);
  res.status(201).json(onboardingPayload(vendor));
});

// Public profile — only approved (must stay after /register, /apply, /me routes)
// Handled below after /me routes to avoid "me" matching :idOrSlug

// ─── Vendor onboarding (authenticated) ──────────────────────────────────────

router.get('/me/onboarding', requireVendor, (req, res) => {
  const store = readStore();
  const vendor = findVendorForUser(store, req.user.id);
  if (!vendor) {
    return res.status(404).json({ error: 'No vendor profile. Start onboarding first.' });
  }
  res.json(onboardingPayload(vendor));
});

router.patch('/me/onboarding', requireVendor, (req, res) => {
  const store = readStore();
  const vendor = findVendorForUser(store, req.user.id);
  if (!vendor) return res.status(404).json({ error: 'No vendor profile found' });

  if (['approved', 'suspended'].includes(vendor.status)) {
    return res.status(400).json({
      error: 'Onboarding is locked after approval. Contact support for profile changes.',
    });
  }

  const body = req.body || {};

  if (typeof body.storeName === 'string' && body.storeName.trim()) {
    vendor.storeName = body.storeName.trim();
    if (body.updateSlug !== false) {
      vendor.slug = slugify(vendor.storeName, vendor.id.slice(0, 8));
    }
  }
  if (typeof body.slug === 'string' && body.slug.trim()) {
    const next = slugify(body.slug, vendor.id.slice(0, 8));
    const clash = store.vendors.find((v) => v.slug === next && v.id !== vendor.id);
    if (clash) return res.status(409).json({ error: 'That store URL is already taken' });
    vendor.slug = next;
  }
  if (typeof body.description === 'string') vendor.description = body.description.trim();
  if (typeof body.contactPhone === 'string') vendor.contactPhone = body.contactPhone.trim();
  if (typeof body.businessType === 'string') vendor.businessType = body.businessType.trim();

  if (body.address && typeof body.address === 'object') {
    vendor.address = {
      line1: body.address.line1 ?? vendor.address?.line1 ?? '',
      line2: body.address.line2 ?? vendor.address?.line2 ?? '',
      city: body.address.city ?? vendor.address?.city ?? '',
      state: body.address.state ?? vendor.address?.state ?? '',
      pincode: body.address.pincode ?? vendor.address?.pincode ?? '',
      country: body.address.country ?? vendor.address?.country ?? 'IN',
    };
  }

  if (Array.isArray(body.categories)) {
    vendor.categories = body.categories.map((c) => String(c).trim()).filter(Boolean);
  }

  if (body.bank && typeof body.bank === 'object') {
    vendor.bank = vendor.bank || {};
    if (typeof body.bank.accountName === 'string') {
      vendor.bank.accountName = body.bank.accountName.trim();
    }
    if (typeof body.bank.ifsc === 'string') {
      vendor.bank.ifsc = body.bank.ifsc.trim().toUpperCase();
    }
    // Accept full account number once; store only last 4
    if (typeof body.bank.accountNumber === 'string' && body.bank.accountNumber.trim()) {
      const num = body.bank.accountNumber.replace(/\s/g, '');
      vendor.bank.accountLast4 = num.slice(-4);
      // demo only — real systems would encrypt full number
      vendor.bank._accountNumberDemo = num;
    } else if (typeof body.bank.accountLast4 === 'string') {
      vendor.bank.accountLast4 = body.bank.accountLast4.slice(-4);
    }
  }

  if (typeof body.onboardingStep === 'string' && ONBOARDING_STEPS.includes(body.onboardingStep)) {
    vendor.onboardingStep = body.onboardingStep;
  }

  // Stay in draft/rejected while editing; pending only after explicit submit
  if (vendor.status === 'rejected') {
    vendor.status = 'draft';
    vendor.rejectionReason = null;
  }

  writeStore(store);
  res.json(onboardingPayload(vendor));
});

router.post('/me/onboarding/submit', requireVendor, (req, res) => {
  const store = readStore();
  const vendor = findVendorForUser(store, req.user.id);
  if (!vendor) return res.status(404).json({ error: 'No vendor profile found' });

  if (vendor.status === 'approved') {
    return res.status(400).json({ error: 'Already approved' });
  }
  if (vendor.status === 'pending') {
    return res.status(400).json({ error: 'Application already submitted and under review' });
  }
  if (vendor.status === 'suspended') {
    return res.status(403).json({ error: 'Account is suspended' });
  }

  // Validation before submit
  const missing = [];
  if (!vendor.storeName) missing.push('storeName');
  if (!vendor.description) missing.push('description');
  if (!vendor.contactPhone) missing.push('contactPhone');
  if (!vendor.businessType) missing.push('businessType');
  if (!vendor.address?.line1 || !vendor.address?.city || !vendor.address?.pincode) {
    missing.push('address');
  }
  if (!vendor.categories?.length) missing.push('categories');
  if (!vendor.bank?.accountName || !vendor.bank?.accountLast4 || !vendor.bank?.ifsc) {
    missing.push('bank details');
  }

  if (missing.length) {
    return res.status(400).json({
      error: 'Complete all onboarding fields before submitting',
      missing,
    });
  }

  vendor.status = 'pending';
  vendor.onboardingStep = 'review';
  vendor.submittedAt = new Date().toISOString();
  vendor.rejectionReason = null;
  writeStore(store);

  res.json({
    ...onboardingPayload(vendor),
    message: 'Application submitted. We will review it shortly.',
  });
});

router.get('/me/profile', requireVendor, (req, res) => {
  const store = readStore();
  const vendor = findVendorForUser(store, req.user.id);
  if (!vendor && req.user.role !== 'admin') {
    return res.status(404).json({ error: 'No vendor profile found' });
  }
  if (!vendor) return res.json(null);
  res.json(onboardingPayload(vendor));
});

router.patch('/me/profile', requireVendor, (req, res) => {
  // Alias limited updates for approved vendors (store name / description only)
  const store = readStore();
  const vendor = findVendorForUser(store, req.user.id);
  if (!vendor) return res.status(404).json({ error: 'No vendor profile found' });

  if (typeof req.body.storeName === 'string' && req.body.storeName.trim()) {
    vendor.storeName = req.body.storeName.trim();
  }
  if (typeof req.body.description === 'string') {
    vendor.description = req.body.description.trim();
  }
  if (typeof req.body.contactPhone === 'string') {
    vendor.contactPhone = req.body.contactPhone.trim();
  }
  writeStore(store);
  res.json(onboardingPayload(vendor));
});

router.get('/me/products', requireVendor, (req, res) => {
  const store = readStore();
  const vendor = findVendorForUser(store, req.user.id);
  if (!vendor) return res.status(404).json({ error: 'No vendor profile found' });

  const list = (store.products || [])
    .filter((p) => p.vendorId === vendor.id)
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  res.json(list);
});

router.post('/me/products', requireVendor, (req, res) => {
  const store = readStore();
  const vendor = findVendorForUser(store, req.user.id);
  if (!vendor) return res.status(404).json({ error: 'No vendor profile found' });
  if (vendor.status !== 'approved') {
    return res.status(403).json({ error: 'Vendor must be approved before listing products' });
  }

  const { name, sku, price, was, lane, laneName, sizes, flag, status } = req.body || {};
  if (!name || price == null) {
    return res.status(400).json({ error: 'name and price are required' });
  }

  const category = (store.categories || []).find((c) => c.id === lane);
  const product = {
    id: randomUUID(),
    vendorId: vendor.id,
    lane: lane || 'l1',
    laneName: laneName || category?.name || 'General',
    name: String(name).trim(),
    sku: sku ? String(sku).trim() : `VN-${Date.now().toString(36).toUpperCase()}`,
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

router.patch('/me/products/:id', requireVendor, (req, res) => {
  const store = readStore();
  const vendor = findVendorForUser(store, req.user.id);
  if (!vendor) return res.status(404).json({ error: 'No vendor profile found' });

  const product = store.products.find(
    (p) => p.id === req.params.id && p.vendorId === vendor.id
  );
  if (!product) return res.status(404).json({ error: 'Product not found' });

  const allowed = ['name', 'sku', 'price', 'was', 'lane', 'laneName', 'sizes', 'flag', 'status'];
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
    } else {
      product[key] = req.body[key];
    }
  }

  writeStore(store);
  res.json(product);
});

router.get('/me/orders', requireVendor, (req, res) => {
  const store = readStore();
  const vendor = findVendorForUser(store, req.user.id);
  if (!vendor) return res.status(404).json({ error: 'No vendor profile found' });

  const orders = (store.orders || [])
    .map((o) => {
      const items = (o.items || []).filter((i) => i.vendorId === vendor.id);
      if (!items.length) return null;
      const subtotal = items.reduce((s, i) => s + (i.lineTotal || 0), 0);
      const commission = Math.round(subtotal * (vendor.commissionRate || 0.12));
      return {
        id: o.id,
        status: o.status,
        createdAt: o.createdAt,
        items,
        subtotal,
        commission,
        vendorPayout: subtotal - commission,
        shippingAddress: o.shippingAddress,
      };
    })
    .filter(Boolean)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  res.json(orders);
});

router.get('/me/dashboard', requireVendor, (req, res) => {
  const store = readStore();
  const vendor = findVendorForUser(store, req.user.id);
  if (!vendor) return res.status(404).json({ error: 'No vendor profile found' });

  const products = (store.products || []).filter((p) => p.vendorId === vendor.id);
  const orderRows = (store.orders || []).flatMap((o) =>
    (o.items || [])
      .filter((i) => i.vendorId === vendor.id)
      .map((i) => ({ ...i, orderStatus: o.status, orderId: o.id, createdAt: o.createdAt }))
  );
  const sales = orderRows.reduce((s, i) => s + (i.lineTotal || 0), 0);
  const commission = Math.round(sales * (vendor.commissionRate || 0.12));

  res.json({
    vendor: onboardingPayload(vendor),
    stats: {
      products: products.length,
      activeProducts: products.filter((p) => p.status === 'active').length,
      orderLines: orderRows.length,
      sales,
      commission,
      payout: sales - commission,
    },
  });
});


// ─── Vendor payouts ──────────────────────────────────────────────────────────

const {
  computeVendorBalance,
  publicPayout,
} = require('../db/payouts');

router.get('/me/balance', requireVendor, (req, res) => {
  const store = readStore();
  const vendor = findVendorForUser(store, req.user.id);
  if (!vendor) return res.status(404).json({ error: 'No vendor profile found' });
  if (vendor.status !== 'approved') {
    return res.status(403).json({ error: 'Vendor must be approved to view payouts' });
  }
  const balance = computeVendorBalance(store, vendor);
  // Don't dump every line item by default on balance endpoint
  const { lines, ...summary } = balance;
  res.json({
    ...summary,
    bank: vendor.bank
      ? {
          accountName: vendor.bank.accountName,
          accountLast4: vendor.bank.accountLast4,
          ifsc: vendor.bank.ifsc,
        }
      : null,
  });
});

router.get('/me/payouts', requireVendor, (req, res) => {
  const store = readStore();
  const vendor = findVendorForUser(store, req.user.id);
  if (!vendor) return res.status(404).json({ error: 'No vendor profile found' });
  const list = (store.payouts || [])
    .filter((p) => p.vendorId === vendor.id)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .map(publicPayout);
  res.json(list);
});

router.post('/me/payouts', requireVendor, (req, res) => {
  const store = readStore();
  const vendor = findVendorForUser(store, req.user.id);
  if (!vendor) return res.status(404).json({ error: 'No vendor profile found' });
  if (vendor.status !== 'approved') {
    return res.status(403).json({ error: 'Vendor must be approved' });
  }
  if (!vendor.bank?.accountLast4 || !vendor.bank?.ifsc || !vendor.bank?.accountName) {
    return res.status(400).json({
      error: 'Complete payout bank details in onboarding before requesting a payout',
    });
  }

  const balance = computeVendorBalance(store, vendor);
  let amount = req.body?.amount != null ? Number(req.body.amount) : balance.available;
  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: 'amount must be a positive number' });
  }
  amount = Math.round(amount);
  if (amount < balance.minPayoutAmount) {
    return res.status(400).json({
      error: `Minimum payout is ${balance.minPayoutAmount}`,
      minPayoutAmount: balance.minPayoutAmount,
    });
  }
  if (amount > balance.available) {
    return res.status(400).json({
      error: 'amount exceeds available balance',
      available: balance.available,
    });
  }

  if (!store.payouts) store.payouts = [];
  const payout = {
    id: randomUUID(),
    vendorId: vendor.id,
    amount,
    status: 'requested',
    method: 'manual',
    bankSnapshot: {
      accountName: vendor.bank.accountName,
      accountLast4: vendor.bank.accountLast4,
      ifsc: vendor.bank.ifsc,
    },
    note: typeof req.body?.note === 'string' ? req.body.note.trim() : null,
    adminNote: null,
    orderIds: balance.orderIds,
    requestedAt: new Date().toISOString(),
    processedAt: null,
    paidAt: null,
    createdAt: new Date().toISOString(),
  };
  store.payouts.push(payout);
  writeStore(store);
  res.status(201).json(publicPayout(payout));
});


// Public storefront profile (after /me so "me" is not captured)
router.get('/:idOrSlug', (req, res) => {
  if (req.params.idOrSlug === 'me') {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const store = readStore();
  const key = req.params.idOrSlug;
  const vendor = (store.vendors || []).find(
    (v) => (v.id === key || v.slug === key) && v.status === 'approved'
  );
  if (!vendor) return res.status(404).json({ error: 'Vendor not found' });

  const products = (store.products || []).filter(
    (p) => p.vendorId === vendor.id && p.status === 'active'
  );
  res.json({
    id: vendor.id,
    storeName: vendor.storeName,
    slug: vendor.slug,
    description: vendor.description,
    products,
  });
});

module.exports = router;
