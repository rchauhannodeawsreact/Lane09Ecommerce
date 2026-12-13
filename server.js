require('dotenv').config();

const path = require('path');
const fs = require('fs');
const express = require('express');
const cors = require('cors');

const identity = require('./middleware/identity');
const authRouter = require('./routes/auth');
const productsRouter = require('./routes/products');
const cartRouter = require('./routes/cart');
const paymentsRouter = require('./routes/payments');
const razorpayRouter = require('./routes/razorpay');
const upiQrRouter = require('./routes/upi-qr');
const ordersRouter = require('./routes/orders');
const adminRouter = require('./routes/admin');
const vendorsRouter = require('./routes/vendors');
const razorpayxRouter = require('./routes/razorpayx');
const { resetStore } = require('./db/database');

const app = express();
const PORT = process.env.PORT || 4000;
const ADMIN_DIR = path.join(__dirname, 'public', 'admin');
const ADMIN_INDEX = path.join(ADMIN_DIR, 'index.html');
const hasReactAdmin = fs.existsSync(ADMIN_INDEX);

app.use(cors({ exposedHeaders: ['x-session-id'] }));
app.use(express.json({ verify: (req, res, buf) => { req.rawBody = buf; } }));

// Static storefront + legacy admin.html
app.use(express.static(path.join(__dirname, 'public')));

// React admin SPA assets (built to public/admin)
if (hasReactAdmin) {
  app.use('/admin', express.static(ADMIN_DIR));
  // SPA fallback for client-side routes
  app.get('/admin/*', (req, res, next) => {
    if (req.path.startsWith('/admin/assets')) return next();
    res.sendFile(ADMIN_INDEX);
  });
  app.get('/admin', (req, res) => res.redirect(301, '/admin/'));
}

app.use(identity);

app.get('/api/health', (req, res) => res.json({
  ok: true,
  sessionId: req.sessionId,
  loggedIn: !!req.user,
  role: req.user?.role || null,
  razorpayConfigured: !!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
  razorpayxConfigured: !!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET && process.env.RAZORPAYX_ACCOUNT_NUMBER),
  reactAdmin: hasReactAdmin,
}));

app.use('/api/auth', authRouter);
app.use('/api/products', productsRouter);
app.use('/api/cart', cartRouter);
app.use('/api/payments/razorpay', razorpayRouter);
app.use('/api/payments/upi-qr', upiQrRouter);
app.use('/api/payments', paymentsRouter);
app.use('/api/orders', ordersRouter);
app.use('/api/admin', adminRouter);
app.use('/api/vendors', vendorsRouter);
app.use('/api/payouts/razorpayx', razorpayxRouter);

app.post('/api/dev/reset', (req, res) => {
  resetStore();
  res.json({ ok: true });
});

app.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`Lane Nine API running on http://localhost:${PORT}`);
  if (hasReactAdmin) {
    console.log(`React admin:  http://localhost:${PORT}/admin/`);
  } else {
    console.log(`Legacy admin: http://localhost:${PORT}/admin.html`);
    console.log(`(Build React admin: cd admin-app && npm install && npm run build)`);
  }
});
