const { randomUUID } = require('crypto');
const { readStore, writeStore } = require('../db/database');
const { resolveSession, touchSession, purgeExpiredSessions } = require('../db/sessions');

// Resolves who's making the request:
//  - Valid Authorization: Bearer <token> (hashed session lookup) → req.user
//  - Else guest via x-session-id → identityKey guest:<sessionId>

module.exports = function identity(req, res, next) {
  const store = readStore();
  const users = Array.isArray(store.users) ? store.users : [];

  const authHeader = req.headers['authorization'] || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

  req.user = null;
  req.token = null;
  req.sessionMeta = null;

  if (token) {
    const resolved = resolveSession(store, token);
    if (resolved) {
      const user = users.find((u) => u.id === resolved.userId);
      if (user && user.status !== 'suspended') {
        req.user = user;
        req.token = token;
        req.sessionMeta = resolved.session;
        // Touch lastSeen occasionally (not every request write) — every ~5 min
        const last = resolved.session.lastSeenAt
          ? new Date(resolved.session.lastSeenAt).getTime()
          : 0;
        if (Date.now() - last > 5 * 60 * 1000) {
          touchSession(store, resolved.tokenHash, { slide: false });
          try {
            writeStore(store);
          } catch (_) {
            /* non-fatal */
          }
        }
      }
    } else {
      // Expired or unknown — drop any migrated cleanup
      if (purgeExpiredSessions(store)) {
        try {
          writeStore(store);
        } catch (_) {
          /* ignore */
        }
      }
    }
  }

  let sessionId = req.headers['x-session-id'];
  if (!sessionId || typeof sessionId !== 'string' || sessionId.length > 80) {
    sessionId = randomUUID();
  }
  res.setHeader('x-session-id', sessionId);
  req.sessionId = sessionId;

  req.identityKey = req.user ? `user:${req.user.id}` : `guest:${sessionId}`;
  next();
};
