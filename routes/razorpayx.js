const express = require('express');
const crypto = require('crypto');
const { readStore, writeStore } = require('../db/database');
const {
  isConfigured,
  createContact,
  createFundAccount,
  createPayout,
  fetchPayout,
} = require('../db/razorpayx-client');
const {
  publicPayout,
  applyRazorpayxEntityToPayout,
} = require('../db/payouts');
const { requireAdmin } = require('../middleware/requireRole');

const router = express.Router();

/**
 * Ensure vendor has RazorpayX contact + fund account.
 * Needs full account number on vendor.bank._accountNumberDemo (from onboarding).
 */
async function ensureVendorFundAccount(store, vendor) {
  const bank = vendor.bank || {};
  const accountNumber = bank._accountNumberDemo;
  if (!accountNumber || !bank.ifsc || !bank.accountName) {
    const err = new Error(
      'Vendor is missing full bank account number, IFSC, or account name. Re-enter bank details in onboarding (full account number is required for RazorpayX).'
    );
    err.code = 'BANK_INCOMPLETE';
    throw err;
  }

  const user = (store.users || []).find((u) => u.id === vendor.userId);

  if (!vendor.razorpayContactId) {
    const contact = await createContact({
      name: bank.accountName || vendor.storeName,
      email: user?.email,
      contact: vendor.contactPhone || undefined,
      referenceId: vendor.id.slice(0, 40),
    });
    vendor.razorpayContactId = contact.id;
  }

  if (!vendor.razorpayFundAccountId) {
    const fa = await createFundAccount({
      contactId: vendor.razorpayContactId,
      accountName: bank.accountName,
      accountNumber,
      ifsc: bank.ifsc,
    });
    vendor.razorpayFundAccountId = fa.id;
  }

  return {
    contactId: vendor.razorpayContactId,
    fundAccountId: vendor.razorpayFundAccountId,
  };
}

/**
 * Disburse a local payout record via RazorpayX.
 * Sets status to processing and stores razorpayPayoutId.
 */
async function disbursePayoutRecord(store, payout, { mode = 'IMPS' } = {}) {
  if (!isConfigured()) {
    const err = new Error(
      'RazorpayX is not configured. Set RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, and RAZORPAYX_ACCOUNT_NUMBER'
    );
    err.code = 'RAZORPAYX_NOT_CONFIGURED';
    throw err;
  }
  if (['paid', 'processing'].includes(payout.status) && payout.razorpayPayoutId) {
    const err = new Error('Payout already submitted to RazorpayX');
    err.code = 'ALREADY_DISBURSED';
    throw err;
  }
  if (['paid'].includes(payout.status)) {
    const err = new Error('Payout is already paid');
    err.code = 'ALREADY_PAID';
    throw err;
  }
  if (['rejected', 'failed'].includes(payout.status) && !payout.razorpayPayoutId) {
    // allow retry after failure without RX id
  } else if (['rejected', 'failed'].includes(payout.status) && payout.razorpayPayoutId) {
    const err = new Error('Create a new payout request to retry after failure');
    err.code = 'RETRY_NEW_PAYOUT';
    throw err;
  }

  const vendor = (store.vendors || []).find((v) => v.id === payout.vendorId);
  if (!vendor) {
    const err = new Error('Vendor not found for payout');
    err.code = 'VENDOR_NOT_FOUND';
    throw err;
  }

  const { fundAccountId, contactId } = await ensureVendorFundAccount(store, vendor);

  const rx = await createPayout({
    fundAccountId,
    amountRupees: payout.amount,
    referenceId: payout.id,
    narration: `LN ${vendor.storeName || 'vendor'}`.slice(0, 30),
    mode,
  });

  payout.method = 'razorpayx';
  payout.status = 'processing';
  payout.razorpayPayoutId = rx.id;
  payout.razorpayFundAccountId = fundAccountId;
  payout.razorpayContactId = contactId;
  payout.razorpayStatus = rx.status || 'processing';
  payout.processedAt = new Date().toISOString();
  payout.failureReason = null;
  if (rx.utr) payout.utr = rx.utr;

  // Apply immediate terminal status if test mode returns processed quickly
  applyRazorpayxEntityToPayout(payout, rx, null);

  writeStore(store);
  return payout;
}

// GET /api/payouts/razorpayx/status — whether X is configured
router.get('/status', (req, res) => {
  res.json({
    configured: isConfigured(),
    hasKeys: !!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
    hasAccountNumber: !!process.env.RAZORPAYX_ACCOUNT_NUMBER,
    webhookSecretConfigured: !!(
      process.env.RAZORPAYX_WEBHOOK_SECRET || process.env.RAZORPAY_WEBHOOK_SECRET
    ),
  });
});

// POST /api/payouts/razorpayx/disburse/:payoutId — admin triggers RazorpayX transfer
router.post('/disburse/:payoutId', requireAdmin, async (req, res) => {
  try {
    const store = readStore();
    const payout = (store.payouts || []).find((p) => p.id === req.params.payoutId);
    if (!payout) return res.status(404).json({ error: 'Payout not found' });

    // Must be approved or requested (auto-approve on disburse)
    if (payout.status === 'requested') {
      payout.status = 'approved';
      payout.processedAt = new Date().toISOString();
    }
    if (!['approved', 'processing', 'failed'].includes(payout.status) && payout.status !== 'requested') {
      // after auto-approve above, allow approved
      if (payout.status !== 'approved') {
        return res.status(400).json({
          error: `Cannot disburse payout in status "${payout.status}"`,
        });
      }
    }

    const mode = req.body?.mode === 'NEFT' || req.body?.mode === 'RTGS' ? req.body.mode : 'IMPS';
    const updated = await disbursePayoutRecord(store, payout, { mode });
    const vendor = (store.vendors || []).find((v) => v.id === updated.vendorId);
    res.json({
      ...publicPayout(updated),
      vendorName: vendor?.storeName || null,
    });
  } catch (err) {
    console.error('RazorpayX disburse error:', err.message, err.data || '');
    const status =
      err.code === 'RAZORPAYX_NOT_CONFIGURED' || err.code === 'RAZORPAY_NOT_CONFIGURED'
        ? 503
        : err.code === 'BANK_INCOMPLETE'
          ? 400
          : err.status || 500;
    res.status(status).json({
      error: err.message,
      code: err.code || 'RAZORPAYX_ERROR',
      details: err.data || undefined,
    });
  }
});

// POST /api/payouts/razorpayx/sync/:payoutId — pull latest status from Razorpay
router.post('/sync/:payoutId', requireAdmin, async (req, res) => {
  try {
    const store = readStore();
    const payout = (store.payouts || []).find((p) => p.id === req.params.payoutId);
    if (!payout) return res.status(404).json({ error: 'Payout not found' });
    if (!payout.razorpayPayoutId) {
      return res.status(400).json({ error: 'No RazorpayX payout id on this record' });
    }
    const entity = await fetchPayout(payout.razorpayPayoutId);
    applyRazorpayxEntityToPayout(payout, entity, null);
    writeStore(store);
    const vendor = (store.vendors || []).find((v) => v.id === payout.vendorId);
    res.json({ ...publicPayout(payout), vendorName: vendor?.storeName || null });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message, code: err.code });
  }
});

/**
 * POST /api/payouts/razorpayx/webhook
 *
 * Configure in Razorpay Dashboard → X → Webhooks (or Shared Webhooks):
 *   URL: https://your-host/api/payouts/razorpayx/webhook
 *   Secret: RAZORPAYX_WEBHOOK_SECRET (falls back to RAZORPAY_WEBHOOK_SECRET)
 *   Events: payout.pending, payout.queued, payout.initiated, payout.processed,
 *           payout.rejected, payout.failed, payout.reversed, payout.updated
 *
 * Signature: HMAC-SHA256(rawBody, secret) === X-Razorpay-Signature
 */
router.post('/webhook', (req, res) => {
  const secret =
    process.env.RAZORPAYX_WEBHOOK_SECRET || process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) {
    return res.status(503).json({
      error: 'RAZORPAYX_WEBHOOK_SECRET (or RAZORPAY_WEBHOOK_SECRET) is not configured',
    });
  }

  const signature = req.headers['x-razorpay-signature'];
  if (!signature || !req.rawBody) {
    return res.status(400).json({ error: 'Missing signature or raw body' });
  }

  const expected = crypto.createHmac('sha256', secret).update(req.rawBody).digest('hex');
  const a = Buffer.from(String(signature));
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(400).json({ error: 'Invalid webhook signature' });
  }

  const event = req.body;
  const eventName = event?.event || '';
  if (!String(eventName).startsWith('payout.')) {
    // Acknowledge unrelated events so Razorpay does not retry forever
    return res.json({ ok: true, ignored: true, event: eventName });
  }

  const entity = event?.payload?.payout?.entity;
  if (!entity || !entity.id) {
    return res.json({ ok: true, ignored: true, reason: 'no payout entity' });
  }

  const store = readStore();
  if (!store.payouts) store.payouts = [];

  // Match by Razorpay payout id, then by reference_id (our local payout id)
  let payout = store.payouts.find((p) => p.razorpayPayoutId === entity.id);
  if (!payout && entity.reference_id) {
    payout = store.payouts.find((p) => p.id === entity.reference_id);
  }
  if (!payout && entity.notes?.lane_nine_payout_id) {
    payout = store.payouts.find((p) => p.id === entity.notes.lane_nine_payout_id);
  }

  if (!payout) {
    console.warn('[razorpayx webhook] no local payout for', entity.id, entity.reference_id);
    return res.json({ ok: true, matched: false });
  }

  applyRazorpayxEntityToPayout(payout, entity, eventName);
  writeStore(store);

  res.json({
    ok: true,
    matched: true,
    payoutId: payout.id,
    status: payout.status,
    razorpayStatus: payout.razorpayStatus,
  });
});

module.exports = router;
module.exports.disbursePayoutRecord = disbursePayoutRecord;
module.exports.ensureVendorFundAccount = ensureVendorFundAccount;
