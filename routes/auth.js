const express = require('express');
const { randomUUID } = require('crypto');
const { readStore, writeStore } = require('../db/database');
const { hashPassword, verifyPassword } = require('../db/auth-utils');
const {
  createTokenPair,
  rotateRefreshToken,
  destroySession,
  destroyAllUserSessions,
  listUserSessions,
  purgeExpiredSessions,
  clientMeta,
} = require('../db/sessions');

const router = express.Router();

const loginAttempts = new Map();
const MAX_FAILS = 8;
const LOCK_MS = 15 * 60 * 1000;

function publicUser(u) {
  const { passwordHash, passwordSalt, ...rest } = u;
  return rest;
}

function mergeGuestCart(store, guestKey, userKey) {
  const guestCart = store.carts[guestKey];
  if (!guestCart || guestCart.items.length === 0) return;
  const userCart = store.carts[userKey] || (store.carts[userKey] = { items: [], promo: null });
  for (const item of guestCart.items) {
    const existing = userCart.items.find((i) => i.productId === item.productId && i.size === item.size);
    if (existing) existing.qty += item.qty;
    else userCart.items.push({ ...item, id: randomUUID() });
  }
  if (!userCart.promo && guestCart.promo) userCart.promo = guestCart.promo;
  delete store.carts[guestKey];
}

function checkLoginThrottle(email) {
  const key = String(email).toLowerCase();
  const row = loginAttempts.get(key);
  if (!row) return null;
  if (row.lockedUntil && Date.now() < row.lockedUntil) {
    const mins = Math.ceil((row.lockedUntil - Date.now()) / 60000);
    return `Too many failed attempts. Try again in ${mins} minute(s).`;
  }
  if (row.lockedUntil && Date.now() >= row.lockedUntil) loginAttempts.delete(key);
  return null;
}

function recordLoginFail(email) {
  const key = String(email).toLowerCase();
  const row = loginAttempts.get(key) || { fails: 0, lockedUntil: null };
  row.fails += 1;
  if (row.fails >= MAX_FAILS) {
    row.lockedUntil = Date.now() + LOCK_MS;
    row.fails = 0;
  }
  loginAttempts.set(key, row);
}

function clearLoginFails(email) {
  loginAttempts.delete(String(email).toLowerCase());
}

function authPayload(pair, user) {
  return {
    token: pair.accessToken || pair.token,
    accessToken: pair.accessToken || pair.token,
    refreshToken: pair.refreshToken,
    tokenType: 'Bearer',
    expiresAt: pair.expiresAt,
    expiresIn: pair.expiresIn,
    refreshExpiresAt: pair.refreshExpiresAt,
    refreshExpiresIn: pair.refreshExpiresIn,
    user: publicUser(user),
  };
}

// POST /api/auth/signup
router.post('/signup', (req, res) => {
  const { name, email, password } = req.body || {};
  if (!name || !email || !password) {
    return res.status(400).json({ error: 'name, email, and password are required' });
  }
  if (String(password).length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }

  const store = readStore();
  purgeExpiredSessions(store);
  const emailNorm = String(email).toLowerCase().trim();
  if (store.users.find((u) => String(u.email).toLowerCase() === emailNorm)) {
    return res.status(409).json({ error: 'An account with that email already exists' });
  }

  const { hash, salt } = hashPassword(password);
  const user = {
    id: randomUUID(),
    name: String(name).trim(),
    email: emailNorm,
    passwordHash: hash,
    passwordSalt: salt,
    role: 'customer',
    status: 'active',
    addresses: [],
    createdAt: new Date().toISOString(),
  };
  store.users.push(user);

  const pair = createTokenPair(store, user.id, clientMeta(req));
  mergeGuestCart(store, `guest:${req.sessionId}`, `user:${user.id}`);
  writeStore(store);

  res.status(201).json(authPayload(pair, user));
});

// POST /api/auth/login
router.post('/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: 'email and password are required' });
  }

  const throttleMsg = checkLoginThrottle(email);
  if (throttleMsg) return res.status(429).json({ error: throttleMsg });

  const store = readStore();
  purgeExpiredSessions(store);
  const emailNorm = String(email).toLowerCase().trim();
  const user = (store.users || []).find((u) => String(u.email).toLowerCase() === emailNorm);

  const valid =
    user &&
    user.passwordHash &&
    user.passwordSalt &&
    verifyPassword(password, user.passwordSalt, user.passwordHash);

  if (!valid) {
    recordLoginFail(emailNorm);
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  if (user.status === 'suspended') {
    return res.status(403).json({ error: 'Account is suspended' });
  }

  clearLoginFails(emailNorm);
  const pair = createTokenPair(store, user.id, clientMeta(req));
  mergeGuestCart(store, `guest:${req.sessionId}`, `user:${user.id}`);
  writeStore(store);

  res.json(authPayload(pair, user));
});

/**
 * POST /api/auth/refresh  { refreshToken }
 * Rotates refresh token: old refresh becomes invalid; new access + refresh returned.
 * Reuse of an old refresh token revokes the entire session family.
 */
router.post('/refresh', (req, res) => {
  const refreshToken = req.body?.refreshToken || req.body?.refresh_token;
  if (!refreshToken) {
    return res.status(400).json({ error: 'refreshToken is required' });
  }

  const store = readStore();
  try {
    const pair = rotateRefreshToken(store, refreshToken, clientMeta(req));
    const { hashToken } = require('../db/sessions');
    const accessHash = hashToken(pair.accessToken);
    const sess = store.sessions[accessHash];
    const userId = sess && sess.userId;
    const fullUser = (store.users || []).find((u) => u.id === userId);
    if (!fullUser) {
      return res.status(401).json({ error: 'User not found for session' });
    }
    if (fullUser.status === 'suspended') {
      destroyAllUserSessions(store, userId);
      writeStore(store);
      return res.status(403).json({ error: 'Account is suspended' });
    }
    writeStore(store);
    res.json(authPayload(pair, fullUser));
  } catch (err) {
    writeStore(store); // persist family revoke on reuse
    res.status(401).json({ error: err.message, code: err.code || 'INVALID_REFRESH' });
  }
});

// POST /api/auth/logout — revoke current session family (access or refresh in body)
router.post('/logout', (req, res) => {
  const store = readStore();
  let revoked = false;
  if (req.token) {
    revoked = destroySession(store, req.token) || revoked;
  }
  const rt = req.body?.refreshToken || req.body?.refresh_token;
  if (rt) {
    revoked = destroySession(store, rt) || revoked;
  }
  writeStore(store);
  if (!req.token && !rt) return res.status(401).json({ error: 'Not logged in' });
  res.json({ ok: true, revoked });
});

router.post('/logout-all', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Not logged in' });
  const store = readStore();
  const count = destroyAllUserSessions(store, req.user.id);
  writeStore(store);
  res.json({ ok: true, revoked: count });
});

router.get('/sessions', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Not logged in' });
  const store = readStore();
  res.json(listUserSessions(store, req.user.id, req.token));
});

router.get('/me', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Not logged in' });
  res.json(publicUser(req.user));
});

router.patch('/me', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Not logged in' });
  const { name, email } = req.body || {};
  const store = readStore();
  const user = store.users.find((u) => u.id === req.user.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (name) user.name = String(name).trim();
  if (email) {
    const emailNorm = String(email).toLowerCase().trim();
    const clash = store.users.find(
      (u) => u.id !== user.id && String(u.email).toLowerCase() === emailNorm
    );
    if (clash) return res.status(409).json({ error: 'Email already in use' });
    user.email = emailNorm;
  }
  writeStore(store);
  res.json(publicUser(user));
});

router.post('/me/addresses', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Not logged in' });
  const { label, line1, line2, city, state, pincode, phone } = req.body || {};
  if (!line1 || !city || !state || !pincode || !phone) {
    return res.status(400).json({ error: 'line1, city, state, pincode, and phone are required' });
  }
  const store = readStore();
  const user = store.users.find((u) => u.id === req.user.id);
  const address = {
    id: randomUUID(),
    label: label || 'Home',
    line1,
    line2: line2 || '',
    city,
    state,
    pincode,
    phone,
  };
  user.addresses = user.addresses || [];
  user.addresses.push(address);
  writeStore(store);
  res.status(201).json(publicUser(user));
});

router.delete('/me/addresses/:addressId', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Not logged in' });
  const store = readStore();
  const user = store.users.find((u) => u.id === req.user.id);
  user.addresses = (user.addresses || []).filter((a) => a.id !== req.params.addressId);
  writeStore(store);
  res.json(publicUser(user));
});

module.exports = router;
