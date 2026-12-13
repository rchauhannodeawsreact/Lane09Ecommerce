/**
 * RazorpayX (Payouts) HTTP client.
 * Uses the same Key ID / Secret as Razorpay Payments when X is enabled on the account.
 * Docs: https://razorpay.com/docs/api/x/payouts/
 */

function getConfig() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  const accountNumber = process.env.RAZORPAYX_ACCOUNT_NUMBER;
  if (!keyId || !keySecret) {
    const err = new Error(
      'Razorpay is not configured. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in .env'
    );
    err.code = 'RAZORPAY_NOT_CONFIGURED';
    throw err;
  }
  if (!accountNumber) {
    const err = new Error(
      'RazorpayX source account not set. Set RAZORPAYX_ACCOUNT_NUMBER in .env (from RazorpayX dashboard)'
    );
    err.code = 'RAZORPAYX_NOT_CONFIGURED';
    throw err;
  }
  return { keyId, keySecret, accountNumber };
}

function isConfigured() {
  return !!(
    process.env.RAZORPAY_KEY_ID &&
    process.env.RAZORPAY_KEY_SECRET &&
    process.env.RAZORPAYX_ACCOUNT_NUMBER
  );
}

async function razorpayxFetch(path, { method = 'GET', body } = {}) {
  const { keyId, keySecret } = getConfig();
  const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    method,
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/json',
    },
    body: body != null ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      data?.error?.description ||
      data?.error?.reason ||
      data?.message ||
      `RazorpayX HTTP ${res.status}`;
    const err = new Error(msg);
    err.code = 'RAZORPAYX_API_ERROR';
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

/** Create a contact for the vendor (idempotent-ish via reference_id). */
async function createContact({ name, email, contact, referenceId }) {
  return razorpayxFetch('/contacts', {
    method: 'POST',
    body: {
      name,
      email: email || undefined,
      contact: contact || undefined,
      type: 'vendor',
      reference_id: referenceId,
      notes: { source: 'lane-nine' },
    },
  });
}

/** Create a bank fund account under a contact. */
async function createFundAccount({ contactId, accountName, accountNumber, ifsc }) {
  return razorpayxFetch('/fund_accounts', {
    method: 'POST',
    body: {
      contact_id: contactId,
      account_type: 'bank_account',
      bank_account: {
        name: accountName,
        ifsc,
        account_number: accountNumber,
      },
    },
  });
}

/**
 * Create a payout from the platform RazorpayX account to a fund account.
 * amountRupees — whole rupees (converted to paise).
 */
async function createPayout({
  fundAccountId,
  amountRupees,
  referenceId,
  narration,
  mode = 'IMPS',
}) {
  const { accountNumber } = getConfig();
  const amountPaise = Math.round(Number(amountRupees) * 100);
  if (!Number.isFinite(amountPaise) || amountPaise < 100) {
    throw Object.assign(new Error('Payout amount must be at least ₹1'), {
      code: 'INVALID_AMOUNT',
    });
  }
  return razorpayxFetch('/payouts', {
    method: 'POST',
    body: {
      account_number: accountNumber,
      fund_account_id: fundAccountId,
      amount: amountPaise,
      currency: 'INR',
      mode,
      purpose: 'payout',
      queue_if_low_balance: true,
      reference_id: String(referenceId).slice(0, 40),
      narration: (narration || 'Lane Nine vendor settlement').slice(0, 30),
      notes: { lane_nine_payout_id: String(referenceId) },
    },
  });
}

async function fetchPayout(razorpayPayoutId) {
  return razorpayxFetch(`/payouts/${razorpayPayoutId}`);
}

module.exports = {
  isConfigured,
  getConfig,
  createContact,
  createFundAccount,
  createPayout,
  fetchPayout,
  razorpayxFetch,
};
