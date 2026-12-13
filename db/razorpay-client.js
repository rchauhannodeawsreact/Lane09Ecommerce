const Razorpay = require('razorpay');

let instance = null;

// Created lazily (not at import time) so the rest of the app still boots
// and serves products/cart/etc. even before Razorpay keys are configured —
// only payment routes fail, with a clear message, until .env is filled in.
function getRazorpay() {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
    throw Object.assign(
      new Error('Razorpay is not configured. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in .env (see .env.example) — free test keys from the Razorpay dashboard.'),
      { code: 'RAZORPAY_NOT_CONFIGURED' }
    );
  }
  if (!instance) {
    instance = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_KEY_SECRET,
    });
  }
  return instance;
}

module.exports = { getRazorpay };
