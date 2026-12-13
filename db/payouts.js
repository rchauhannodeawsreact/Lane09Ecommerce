// Shared vendor earnings + payout balance helpers.

const DEFAULT_ELIGIBLE = ['delivered'];
const DEFAULT_MIN_PAYOUT = 100;

function getPayoutSettings(store) {
  const s = store.settings || {};
  return {
    eligibleStatuses: Array.isArray(s.payoutEligibleStatuses) && s.payoutEligibleStatuses.length
      ? s.payoutEligibleStatuses
      : DEFAULT_ELIGIBLE,
    minPayoutAmount: typeof s.minPayoutAmount === 'number' ? s.minPayoutAmount : DEFAULT_MIN_PAYOUT,
    currency: s.currency || 'INR',
  };
}

function vendorLineItems(store, vendorId, eligibleStatuses) {
  const statuses = new Set(eligibleStatuses);
  const rows = [];
  for (const order of store.orders || []) {
    if (!statuses.has(order.status)) continue;
    for (const item of order.items || []) {
      if (item.vendorId !== vendorId) continue;
      rows.push({
        orderId: order.id,
        orderStatus: order.status,
        createdAt: order.createdAt,
        productId: item.productId,
        name: item.name,
        qty: item.qty,
        lineTotal: item.lineTotal || 0,
      });
    }
  }
  return rows;
}

function sumPayouts(store, vendorId, statuses) {
  const set = new Set(statuses);
  return (store.payouts || [])
    .filter((p) => p.vendorId === vendorId && set.has(p.status))
    .reduce((s, p) => s + (p.amount || 0), 0);
}

function computeVendorBalance(store, vendor) {
  const { eligibleStatuses, minPayoutAmount, currency } = getPayoutSettings(store);
  const rate = vendor.commissionRate ?? store.settings?.defaultCommissionRate ?? 0.12;
  const lines = vendorLineItems(store, vendor.id, eligibleStatuses);
  const grossSales = lines.reduce((s, r) => s + r.lineTotal, 0);
  const commission = Math.round(grossSales * rate);
  const earned = grossSales - commission;

  const paid = sumPayouts(store, vendor.id, ['paid']);
  const reserved = sumPayouts(store, vendor.id, ['requested', 'approved', 'processing']);
  const available = Math.max(0, earned - paid - reserved);

  const orderIds = [...new Set(lines.map((l) => l.orderId))];

  return {
    currency,
    commissionRate: rate,
    eligibleStatuses,
    minPayoutAmount,
    grossSales,
    commission,
    earned,
    paid,
    reserved,
    available,
    canRequest: available >= minPayoutAmount,
    orderCount: orderIds.length,
    lineCount: lines.length,
    orderIds,
    lines,
  };
}

function publicPayout(p) {
  return {
    id: p.id,
    vendorId: p.vendorId,
    amount: p.amount,
    status: p.status,
    method: p.method || 'manual',
    bankSnapshot: p.bankSnapshot || null,
    note: p.note || null,
    adminNote: p.adminNote || null,
    requestedAt: p.requestedAt || null,
    processedAt: p.processedAt || null,
    paidAt: p.paidAt || null,
    createdAt: p.createdAt,
    // RazorpayX
    razorpayPayoutId: p.razorpayPayoutId || null,
    razorpayFundAccountId: p.razorpayFundAccountId || null,
    razorpayContactId: p.razorpayContactId || null,
    razorpayStatus: p.razorpayStatus || null,
    failureReason: p.failureReason || null,
    utr: p.utr || null,
  };
}

/** Map RazorpayX payout status / webhook event → local status */
function mapRazorpayxStatus(rxStatus, eventName) {
  const s = String(rxStatus || '').toLowerCase();
  const ev = String(eventName || '').toLowerCase();

  if (ev.includes('processed') || s === 'processed') return 'paid';
  if (ev.includes('reversed') || s === 'reversed') return 'failed';
  if (ev.includes('rejected') || s === 'rejected') return 'rejected';
  if (ev.includes('failed') || s === 'failed') return 'failed';
  if (ev.includes('queued') || s === 'queued' || s === 'pending' || s === 'scheduled') {
    return 'processing';
  }
  if (ev.includes('initiated') || s === 'processing' || s === 'initiated') return 'processing';
  return null; // unknown — leave local status unchanged
}

function applyRazorpayxEntityToPayout(payout, entity, eventName) {
  if (!payout || !entity) return false;
  payout.razorpayPayoutId = entity.id || payout.razorpayPayoutId;
  payout.razorpayStatus = entity.status || payout.razorpayStatus;
  payout.method = 'razorpayx';
  if (entity.utr) payout.utr = entity.utr;
  if (entity.fund_account_id) payout.razorpayFundAccountId = entity.fund_account_id;
  if (entity.status_details?.description || entity.failure_reason) {
    payout.failureReason =
      entity.status_details?.description || entity.failure_reason || payout.failureReason;
  }

  const mapped = mapRazorpayxStatus(entity.status, eventName);
  if (mapped) {
    payout.status = mapped;
    payout.processedAt = new Date().toISOString();
    if (mapped === 'paid') {
      payout.paidAt = new Date().toISOString();
      payout.failureReason = null;
    }
    if (mapped === 'failed' || mapped === 'rejected') {
      payout.paidAt = null;
    }
  }
  return true;
}

module.exports = {
  getPayoutSettings,
  computeVendorBalance,
  publicPayout,
  vendorLineItems,
  mapRazorpayxStatus,
  applyRazorpayxEntityToPayout,
};
