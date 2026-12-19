import { Router } from 'express';
import { pool } from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { HttpError } from '../services/documentService.js';

const router = Router();
router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const orgId = req.user.organization_id;
    const search = (req.query.search || '').trim();
    const category = (req.query.category || '').trim();

    let sql = `SELECT * FROM products WHERE organization_id = ? AND is_active = 1`;
    const params = [orgId];

    if (search) {
      sql += ` AND (name LIKE ? OR sku LIKE ? OR barcode LIKE ? OR category LIKE ?)`;
      const like = `%${search}%`;
      params.push(like, like, like, like);
    }
    if (category) {
      sql += ` AND category = ?`;
      params.push(category);
    }

    sql += ` ORDER BY category ASC, name ASC`;
    const [products] = await pool.query(sql, params);
    res.json({
      products: products.map((p) => ({ ...p, is_serialized: Boolean(p.is_serialized) }))
    });
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const orgId = req.user.organization_id;
    const {
      sku,
      barcode,
      name,
      category,
      description,
      unit,
      base_price,
      cost_price,
      tax_rate,
      is_serialized,
      min_stock_threshold,
      stock_on_hand
    } = req.body;

    if (!sku || !name) throw new HttpError(400, 'SKU and product name are required.');

    const [ins] = await pool.query(
      `INSERT INTO products (
        organization_id, sku, barcode, name, category, description, unit,
        base_price, cost_price, tax_rate, is_serialized, min_stock_threshold, stock_on_hand
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        orgId,
        sku.trim().toUpperCase(),
        barcode || null,
        name.trim(),
        category || 'General',
        description || null,
        unit || 'pcs',
        Number(base_price || 0),
        Number(cost_price || 0),
        Number(tax_rate || 0),
        is_serialized ? 1 : 0,
        Number(min_stock_threshold ?? 5),
        Number(stock_on_hand ?? 0)
      ]
    );

    const [rows] = await pool.query(`SELECT * FROM products WHERE id = ?`, [ins.insertId]);
    res.status(201).json({ product: { ...rows[0], is_serialized: Boolean(rows[0].is_serialized) } });
  })
);

router.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const orgId = req.user.organization_id;
    const [existing] = await pool.query(
      `SELECT * FROM products WHERE id = ? AND organization_id = ?`,
      [req.params.id, orgId]
    );
    if (!existing.length) throw new HttpError(404, 'Product not found.');

    const b = req.body;
    const cur = existing[0];
    await pool.query(
      `UPDATE products SET
        sku = ?, barcode = ?, name = ?, category = ?, description = ?, unit = ?,
        base_price = ?, cost_price = ?, tax_rate = ?, is_serialized = ?,
        min_stock_threshold = ?, stock_on_hand = ?
       WHERE id = ?`,
      [
        b.sku ? b.sku.trim().toUpperCase() : cur.sku,
        b.barcode !== undefined ? b.barcode : cur.barcode,
        b.name ?? cur.name,
        b.category ?? cur.category,
        b.description !== undefined ? b.description : cur.description,
        b.unit ?? cur.unit,
        b.base_price !== undefined ? Number(b.base_price) : cur.base_price,
        b.cost_price !== undefined ? Number(b.cost_price) : cur.cost_price,
        b.tax_rate !== undefined ? Number(b.tax_rate) : cur.tax_rate,
        b.is_serialized !== undefined ? (b.is_serialized ? 1 : 0) : cur.is_serialized,
        b.min_stock_threshold !== undefined ? Number(b.min_stock_threshold) : cur.min_stock_threshold,
        b.stock_on_hand !== undefined ? Number(b.stock_on_hand) : cur.stock_on_hand,
        cur.id
      ]
    );

    const [rows] = await pool.query(`SELECT * FROM products WHERE id = ?`, [cur.id]);
    res.json({ product: { ...rows[0], is_serialized: Boolean(rows[0].is_serialized) } });
  })
);

export default router;
