import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { pool, withTransaction } from '../config/db.js';
import { requireAuth, signToken } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { HttpError } from '../services/documentService.js';

const router = Router();

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const { email, password } = req.body;
    if (!email || !password) {
      throw new HttpError(400, 'Email and password are required.');
    }

    const [rows] = await pool.query(
      `SELECT u.*, o.name AS organization_name, o.slug AS organization_slug, o.currency_symbol, o.accent_color
       FROM users u
       JOIN organizations o ON o.id = u.organization_id
       WHERE u.email = ?`,
      [email.trim().toLowerCase()]
    );

    if (!rows.length) {
      throw new HttpError(401, 'Invalid email or password.');
    }

    const user = rows[0];
    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      throw new HttpError(401, 'Invalid email or password.');
    }

    const token = signToken(user);
    res.json({
      token,
      user: {
        id: user.id,
        organization_id: user.organization_id,
        organization_name: user.organization_name,
        organization_slug: user.organization_slug,
        currency_symbol: user.currency_symbol,
        accent_color: user.accent_color,
        full_name: user.full_name,
        email: user.email,
        role: user.role
      }
    });
  })
);

router.post(
  '/register',
  asyncHandler(async (req, res) => {
    const { organization_name, full_name, email, password } = req.body;
    if (!organization_name || !full_name || !email || !password) {
      throw new HttpError(400, 'Organization name, full name, email, and password are required.');
    }

    const normalizedEmail = email.trim().toLowerCase();
    const [existing] = await pool.query(`SELECT id FROM users WHERE email = ?`, [normalizedEmail]);
    if (existing.length) {
      throw new HttpError(409, 'An account with this email already exists.');
    }

    const result = await withTransaction(async (conn) => {
      const slugBase = organization_name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '')
        .slice(0, 40) || 'workspace';
      const slug = `${slugBase}-${Math.floor(1000 + Math.random() * 9000)}`;

      const [orgRes] = await conn.query(
        `INSERT INTO organizations (name, slug, email, default_terms)
         VALUES (?, ?, ?, ?)`,
        [
          organization_name.trim(),
          slug,
          normalizedEmail,
          '1. Goods remain property of seller until full payment.\n2. Delivery subject to formal Challan sign-off.'
        ]
      );
      const orgId = orgRes.insertId;
      const hash = await bcrypt.hash(password, 10);

      const [userRes] = await conn.query(
        `INSERT INTO users (organization_id, full_name, email, password_hash, role)
         VALUES (?, ?, ?, ?, 'ADMIN')`,
        [orgId, full_name.trim(), normalizedEmail, hash]
      );

      const [users] = await conn.query(
        `SELECT u.*, o.name AS organization_name, o.slug AS organization_slug, o.currency_symbol, o.accent_color
         FROM users u JOIN organizations o ON o.id = u.organization_id WHERE u.id = ?`,
        [userRes.insertId]
      );
      return users[0];
    });

    const token = signToken(result);
    res.status(201).json({
      token,
      user: {
        id: result.id,
        organization_id: result.organization_id,
        organization_name: result.organization_name,
        organization_slug: result.organization_slug,
        currency_symbol: result.currency_symbol,
        accent_color: result.accent_color,
        full_name: result.full_name,
        email: result.email,
        role: result.role
      }
    });
  })
);

router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const [rows] = await pool.query(
      `SELECT u.id, u.organization_id, u.full_name, u.email, u.role,
              o.name AS organization_name, o.slug AS organization_slug, o.currency_symbol, o.accent_color
       FROM users u JOIN organizations o ON o.id = u.organization_id
       WHERE u.id = ?`,
      [req.user.id]
    );
    res.json({ user: rows[0] });
  })
);

export default router;
