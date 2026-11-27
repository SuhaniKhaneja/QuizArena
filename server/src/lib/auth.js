import jwt from 'jsonwebtoken';
import { AppError } from './errors.js';

export const signToken = (user) =>
  jwt.sign({ sub: user.id, role: user.role, name: user.name }, process.env.JWT_SECRET, {
    expiresIn: '8h',
  });

export function verifyToken(token) {
  try {
    const p = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    return { id: p.sub, role: p.role, name: p.name };
  } catch {
    throw new AppError(401, 'Invalid or expired token');
  }
}

export function requireAuth(req, res, next) {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) throw new AppError(401, 'Authentication required');
  req.user = verifyToken(token);
  next();
}

export const requireRole = (role) => (req, res, next) => {
  if (req.user.role !== role) throw new AppError(403, `Only a ${role} can do this`);
  next();
};
