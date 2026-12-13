const crypto = require('crypto');

function envMs(name, defaultMs) {
  const n = Number(process.env[name]);
  if (Number.isFinite(n) && n > 0) return n;
  return defaultMs;
}

/** Access token TTL — default 15 minutes */
function accessTtlMs() {
  const min = Number(process.env.ACCESS_TOKEN_TTL_MINUTES);
  if (Number.isFinite(min) && min > 0) return min * 60 * 1000;
  return 15 * 60 * 1000;
}

/** Refresh token TTL — default 7 days (SESSION_TTL_HOURS kept as alias) */
function refreshTtlMs() {
  const hours = Number(process.env.REFRESH_TOKEN_TTL_HOURS || process.env.SESSION_TTL_HOURS);
  if (Number.isFinite(hours) && hours > 0) return hours * 60 * 60 * 1000;
  return 7 * 24 * 60 * 60 * 1000;
}

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken), 'utf8').digest('hex');
}

function generateRawToken(prefix) {
  return `${prefix}_${crypto.randomBytes(32).toString('hex')}`;
}

function ensureSessionMap(store) {
  if (!store.sessions || typeof store.sessions !== 'object' || Array.isArray(store.sessions)) {
    store.sessions = {};
  }
  return store.sessions;
}

function isExpired(session) {
  if (!session || typeof session !== 'object') return true;
  if (session.revoked) return true;
  if (!session.expiresAt) return false;
  return Date.now() > new Date(session.expiresAt).getTime();
}

function purgeExpiredSessions(store) {
  const sessions = ensureSessionMap(store);
  let changed = false;
  for (const [key, val] of Object.entries(sessions)) {
    if (typeof val === 'string') {
      delete sessions[key];
      changed = true;
      continue;
    }
    if (!val || typeof val !== 'object') {
      delete sessions[key];
      changed = true;
      continue;
    }
    // Keep revoked refresh tokens that were rotated (reuse detection window)
    if (val.type === 'refresh' && val.replacedBy && val.expiresAt) {
      if (Date.now() > new Date(val.expiresAt).getTime()) {
        delete sessions[key];
        changed = true;
      }
      continue;
    }
    if (isExpired(val)) {
      delete sessions[key];
      changed = true;
    }
  }
  return changed;
}

function revokeFamily(store, familyId) {
  if (!familyId) return 0;
  const sessions = ensureSessionMap(store);
  let n = 0;
  for (const [key, val] of Object.entries(sessions)) {
    if (val && typeof val === 'object' && val.familyId === familyId) {
      delete sessions[key];
      n += 1;
    }
  }
  return n;
}

/**
 * Issue access + refresh token pair (refresh rotation baseline).
 * Only hashes are stored server-side.
 */
function createTokenPair(store, userId, meta = {}) {
  purgeExpiredSessions(store);
  const sessions = ensureSessionMap(store);
  const familyId = crypto.randomUUID();
  const now = new Date();

  const rawAccess = generateRawToken('lna');
  const rawRefresh = generateRawToken('lnr');
  const accessHash = hashToken(rawAccess);
  const refreshHash = hashToken(rawRefresh);

  const accessExp = new Date(now.getTime() + accessTtlMs());
  const refreshExp = new Date(now.getTime() + refreshTtlMs());

  const baseMeta = {
    userId,
    familyId,
    createdAt: now.toISOString(),
    lastSeenAt: now.toISOString(),
    ip: meta.ip || null,
    userAgent: meta.userAgent ? String(meta.userAgent).slice(0, 300) : null,
    revoked: false,
  };

  sessions[accessHash] = {
    ...baseMeta,
    type: 'access',
    expiresAt: accessExp.toISOString(),
  };

  sessions[refreshHash] = {
    ...baseMeta,
    type: 'refresh',
    expiresAt: refreshExp.toISOString(),
    rotatedFrom: null,
    generation: 1,
  };

  return {
    token: rawAccess,
    accessToken: rawAccess,
    refreshToken: rawRefresh,
    tokenType: 'Bearer',
    expiresAt: accessExp.toISOString(),
    expiresIn: Math.floor(accessTtlMs() / 1000),
    refreshExpiresAt: refreshExp.toISOString(),
    refreshExpiresIn: Math.floor(refreshTtlMs() / 1000),
    familyId,
  };
}

/** @deprecated use createTokenPair — kept for call-site compatibility */
function createSession(store, userId, meta = {}) {
  return createTokenPair(store, userId, meta);
}

/**
 * Resolve bearer access token only.
 */
function resolveSession(store, rawToken) {
  if (!rawToken || typeof rawToken !== 'string') return null;
  const sessions = ensureSessionMap(store);
  const tokenHash = hashToken(rawToken.trim());
  let session = sessions[tokenHash];

  // Legacy: plaintext UUID or ln_ token keyed directly
  if (!session && sessions[rawToken]) {
    const legacy = sessions[rawToken];
    if (typeof legacy === 'string') {
      delete sessions[rawToken];
      return null; // force re-login under new scheme
    }
  }

  if (!session || typeof session !== 'object') return null;
  if (session.revoked || isExpired(session)) {
    delete sessions[tokenHash];
    return null;
  }
  // Refresh tokens must not authorize API calls
  if (session.type === 'refresh') return null;
  // Legacy sessions without type treated as access
  if (session.type && session.type !== 'access') return null;

  return { tokenHash, session, userId: session.userId };
}

/**
 * Rotate refresh token: invalidate presented refresh (+ its access family siblings
 * optionally keep family), issue new access+refresh.
 *
 * Reuse detection: if refresh was already rotated (missing or marked), revoke family.
 */
function rotateRefreshToken(store, rawRefreshToken, meta = {}) {
  if (!rawRefreshToken || typeof rawRefreshToken !== 'string') {
    const err = new Error('refreshToken is required');
    err.code = 'INVALID_REFRESH';
    throw err;
  }

  purgeExpiredSessions(store);
  const sessions = ensureSessionMap(store);
  const refreshHash = hashToken(rawRefreshToken.trim());
  const session = sessions[refreshHash];

  // Reuse / unknown: if token was already rotated away, family may still exist
  if (!session) {
    const err = new Error('Invalid or expired refresh token');
    err.code = 'INVALID_REFRESH';
    throw err;
  }

  if (session.type !== 'refresh') {
    const err = new Error('Invalid refresh token');
    err.code = 'INVALID_REFRESH';
    throw err;
  }

  // Already rotated — reuse detection → revoke entire family
  if (session.replacedBy) {
    revokeFamily(store, session.familyId);
    const err = new Error('Refresh token reuse detected — all sessions revoked');
    err.code = 'REFRESH_REUSE';
    throw err;
  }

  if (session.revoked || isExpired(session)) {
    revokeFamily(store, session.familyId);
    const err = new Error('Refresh token expired or revoked');
    err.code = 'INVALID_REFRESH';
    throw err;
  }

  const familyId = session.familyId;
  const userId = session.userId;
  const generation = (session.generation || 1) + 1;

  // Mark old refresh as rotated (keep briefly for reuse detection window)
  session.replacedBy = 'pending';
  session.revoked = true;

  // Drop all access tokens in this family
  for (const [key, val] of Object.entries(sessions)) {
    if (val && val.familyId === familyId && val.type === 'access') {
      delete sessions[key];
    }
  }

  const now = new Date();
  const rawAccess = generateRawToken('lna');
  const rawRefresh = generateRawToken('lnr');
  const accessHash = hashToken(rawAccess);
  const newRefreshHash = hashToken(rawRefresh);
  const accessExp = new Date(now.getTime() + accessTtlMs());
  const refreshExp = new Date(now.getTime() + refreshTtlMs());

  const baseMeta = {
    userId,
    familyId,
    createdAt: now.toISOString(),
    lastSeenAt: now.toISOString(),
    ip: meta.ip || session.ip || null,
    userAgent: meta.userAgent
      ? String(meta.userAgent).slice(0, 300)
      : session.userAgent || null,
    revoked: false,
  };

  sessions[accessHash] = {
    ...baseMeta,
    type: 'access',
    expiresAt: accessExp.toISOString(),
  };

  sessions[newRefreshHash] = {
    ...baseMeta,
    type: 'refresh',
    expiresAt: refreshExp.toISOString(),
    rotatedFrom: refreshHash,
    generation,
  };

  // Point old refresh at new hash for reuse detection, then we can delete old
  // Keep old revoked record for short reuse detection — delete after linking
  session.replacedBy = newRefreshHash;
  // Remove old refresh key to avoid growth; reuse of old raw token won't find session
  // For true reuse detection after delete, store a denylist — optional:
  // Keep revoked refresh for 24h
  session.expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
  session.revoked = true;

  return {
    token: rawAccess,
    accessToken: rawAccess,
    refreshToken: rawRefresh,
    tokenType: 'Bearer',
    expiresAt: accessExp.toISOString(),
    expiresIn: Math.floor(accessTtlMs() / 1000),
    refreshExpiresAt: refreshExp.toISOString(),
    refreshExpiresIn: Math.floor(refreshTtlMs() / 1000),
    familyId,
  };
}

function touchSession(store, tokenHash, { slide = false } = {}) {
  const sessions = ensureSessionMap(store);
  const session = sessions[tokenHash];
  if (!session || typeof session !== 'object') return false;
  const now = new Date();
  session.lastSeenAt = now.toISOString();
  if (slide && session.type === 'access') {
    session.expiresAt = new Date(now.getTime() + accessTtlMs()).toISOString();
  }
  return true;
}

function destroySession(store, rawToken) {
  if (!rawToken) return false;
  const sessions = ensureSessionMap(store);
  const tokenHash = hashToken(rawToken);
  const session = sessions[tokenHash];
  if (session && session.familyId) {
    // Logout current device/family
    return revokeFamily(store, session.familyId) > 0;
  }
  if (sessions[tokenHash]) {
    delete sessions[tokenHash];
    return true;
  }
  if (sessions[rawToken]) {
    delete sessions[rawToken];
    return true;
  }
  return false;
}

function destroyAllUserSessions(store, userId) {
  const sessions = ensureSessionMap(store);
  let n = 0;
  for (const [key, val] of Object.entries(sessions)) {
    const uid = typeof val === 'string' ? val : val && val.userId;
    if (uid === userId) {
      delete sessions[key];
      n += 1;
    }
  }
  return n;
}

function listUserSessions(store, userId, currentRawToken) {
  const sessions = ensureSessionMap(store);
  const currentHash = currentRawToken ? hashToken(currentRawToken) : null;
  const families = new Map();

  for (const [key, val] of Object.entries(sessions)) {
    if (!val || typeof val !== 'object') continue;
    if (val.userId !== userId) continue;
    if (isExpired(val) && !val.replacedBy) continue;
    if (val.type === 'refresh' && val.revoked) continue;
    const fid = val.familyId || key;
    const row = families.get(fid) || {
      familyId: fid,
      createdAt: val.createdAt,
      expiresAt: val.expiresAt,
      lastSeenAt: val.lastSeenAt,
      ip: val.ip,
      userAgent: val.userAgent,
      current: false,
    };
    if (val.type === 'refresh' && !val.revoked) {
      row.expiresAt = val.expiresAt;
      row.generation = val.generation;
    }
    if (key === currentHash) row.current = true;
    if (val.lastSeenAt && (!row.lastSeenAt || val.lastSeenAt > row.lastSeenAt)) {
      row.lastSeenAt = val.lastSeenAt;
    }
    families.set(fid, row);
  }

  return [...families.values()].sort(
    (a, b) => new Date(b.lastSeenAt || b.createdAt) - new Date(a.lastSeenAt || a.createdAt)
  );
}

function clientMeta(req) {
  return {
    ip:
      req.headers['x-forwarded-for']?.toString().split(',')[0]?.trim() ||
      req.socket?.remoteAddress ||
      null,
    userAgent: req.headers['user-agent'] || null,
  };
}

module.exports = {
  accessTtlMs,
  refreshTtlMs,
  sessionTtlMs: refreshTtlMs,
  hashToken,
  generateRawToken,
  createSession,
  createTokenPair,
  rotateRefreshToken,
  resolveSession,
  touchSession,
  destroySession,
  destroyAllUserSessions,
  listUserSessions,
  purgeExpiredSessions,
  revokeFamily,
  clientMeta,
  ensureSessionMap,
};
