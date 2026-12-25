import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import jwt, { JwtPayload } from 'jsonwebtoken';
import { config } from '../config';
import { ApiError } from './errors';

export type UserRole = 'customer' | 'organizer';

export interface AuthUser {
  id: number;
  email: string;
  role: UserRole;
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

export function createToken(user: AuthUser): string {
  return jwt.sign({ email: user.email, role: user.role }, config.jwtSecret, {
    subject: String(user.id),
    expiresIn: 24 * 60 * 60,
  });
}

export function readToken(token: string): AuthUser {
  let payload: JwtPayload;
  try {
    payload = jwt.verify(token, config.jwtSecret) as JwtPayload;
  } catch {
    throw new ApiError(401, 'UNAUTHORIZED', 'Please sign in again.');
  }
  const id = Number(payload.sub);
  const role = payload.role;
  const email = payload.email;
  if (!Number.isInteger(id) || (role !== 'customer' && role !== 'organizer') || typeof email !== 'string') {
    throw new ApiError(401, 'UNAUTHORIZED', 'Please sign in again.');
  }
  return { id, email, role };
}

function bearerToken(header: string | undefined): string | null {
  if (!header) return null;
  const [kind, value] = header.split(' ');
  return kind?.toLowerCase() === 'bearer' && value ? value : null;
}

export function optionalUser(authorization: string | undefined): AuthUser | null {
  const token = bearerToken(authorization);
  if (!token) return null;
  try {
    return readToken(token);
  } catch {
    return null;
  }
}

export function requireUser(authorization: string | undefined): AuthUser {
  const token = bearerToken(authorization);
  if (!token) throw new ApiError(401, 'UNAUTHORIZED', 'Please sign in.');
  return readToken(token);
}

export function requireRole(user: AuthUser, role: UserRole): void {
  if (user.role !== role) {
    throw new ApiError(403, 'FORBIDDEN', `Only an ${role} can do that.`);
  }
}
