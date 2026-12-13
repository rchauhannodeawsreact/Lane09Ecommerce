// Role guards. Must run after identity middleware.

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Authentication required' });
  if (req.user.status === 'suspended') {
    return res.status(403).json({ error: 'Account is suspended' });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Authentication required' });
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
  if (req.user.status === 'suspended') {
    return res.status(403).json({ error: 'Account is suspended' });
  }
  next();
}

function requireVendor(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Authentication required' });
  if (req.user.role !== 'vendor' && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Vendor access required' });
  }
  if (req.user.status === 'suspended') {
    return res.status(403).json({ error: 'Account is suspended' });
  }
  next();
}

module.exports = { requireAuth, requireAdmin, requireVendor };
