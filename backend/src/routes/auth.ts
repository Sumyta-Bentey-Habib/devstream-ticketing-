import { Router } from 'express';
import { createToken, hashPassword, requireUser, verifyPassword } from '../lib/auth';
import { now } from '../lib/clock';
import { query } from '../lib/db';
import { ApiError } from '../lib/errors';
import { asyncRoute } from '../lib/http';

export const authRouter = Router();

interface UserRow {
  id: number;
  email: string;
  name: string;
  role: 'customer' | 'organizer';
  password_hash: string;
}

function publicUser(user: Pick<UserRow, 'id' | 'email' | 'name' | 'role'>) {
  return { id: user.id, email: user.email, name: user.name, role: user.role };
}

authRouter.post(
  '/register',
  asyncRoute(async (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const name = String(req.body?.name ?? '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new ApiError(400, 'BAD_EMAIL', 'Enter a valid email address.');
    }
    if (password.length < 8) {
      throw new ApiError(400, 'WEAK_PASSWORD', 'Use a password with at least 8 characters.');
    }
    const displayName = name || email.split('@')[0];

    const existing = await query('SELECT id FROM users WHERE email = $1', [email]);
    if (existing.rowCount) {
      throw new ApiError(409, 'EMAIL_TAKEN', 'An account with this email already exists.');
    }
    const inserted = await query<UserRow>(
      `INSERT INTO users (email, name, password_hash, role, created_at)
       VALUES ($1, $2, $3, 'customer', $4)
       RETURNING id, email, name, role, password_hash`,
      [email, displayName, hashPassword(password), now()],
    );
    const user = inserted.rows[0];
    res.status(201).json({ token: createToken(user), user: publicUser(user) });
  }),
);

authRouter.post(
  '/login',
  asyncRoute(async (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const result = await query<UserRow>(
      'SELECT id, email, name, role, password_hash FROM users WHERE email = $1',
      [email],
    );
    const user = result.rows[0];
    if (!user || !verifyPassword(password, user.password_hash)) {
      throw new ApiError(401, 'BAD_CREDENTIALS', 'Email or password is incorrect.');
    }
    res.json({ token: createToken(user), user: publicUser(user) });
  }),
);

authRouter.get(
  '/me',
  asyncRoute(async (req, res) => {
    const auth = requireUser(req.header('authorization'));
    const result = await query<Pick<UserRow, 'id' | 'email' | 'name' | 'role'>>(
      'SELECT id, email, name, role FROM users WHERE id = $1',
      [auth.id],
    );
    if (!result.rows[0]) throw new ApiError(401, 'UNAUTHORIZED', 'Please sign in again.');
    res.json({ user: publicUser(result.rows[0]) });
  }),
);
