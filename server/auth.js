import jwt from 'jsonwebtoken';
import { db } from './db.js';

const JWT_SECRET = process.env.JWT_SECRET || 'gym-saas-dev-secret-change-in-prod';

export function signToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      role: user.role,
      tenantId: user.tenant_id || null,
      email: user.email,
      name: user.name
    },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = db
      .prepare('SELECT id, email, role, name, tenant_id FROM users WHERE id = ?')
      .get(payload.sub);
    if (!user) {
      return res.status(401).json({ error: 'User no longer exists' });
    }
    if (user.role === 'owner' && user.tenant_id) {
      const tenant = db
        .prepare('SELECT status FROM tenants WHERE id = ?')
        .get(user.tenant_id);
      if (!tenant || tenant.status !== 'active') {
        return res.status(403).json({ error: 'Gym account is suspended or inactive' });
      }
    }
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
}

export function requireOwner(req, res, next) {
  if (req.user?.role !== 'owner' || !req.user?.tenant_id) {
    return res.status(403).json({ error: 'Gym owner account required' });
  }
  next();
}
