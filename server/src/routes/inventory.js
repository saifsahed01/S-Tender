import { Router } from 'express';
import { pool, withTransaction } from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import {
  createImmutableReversal,
  getInventoryOverview,
  quarantineDefectiveStock,
  receiveStockAndSerials,
  resolveRmaCase,
  scanSerialTransition,
  SERIAL_TRANSITIONS,
  syncProductAlerts
} from '../services/inventoryService.js';
import { recordAudit } from '../services/auditService.js';

const router = Router();
router.use(requireAuth);

router.get(
  '/overview',
  asyncHandler(async (req, res) => {
    const data = await getInventoryOverview(req.user.organization_id);
    res.json(data);
  })
);

router.post(
  '/receive',
  asyncHandler(async (req, res) => {
    const product = await receiveStockAndSerials(
      req.user.organization_id,
      req.user.id,
      req.body
    );
    res.status(201).json({ product });
  })
);

router.post(
  '/reservations/:id/release',
  asyncHandler(async (req, res) => {
    const orgId = req.user.organization_id;
    const resId = Number(req.params.id);
    const reason = req.body?.reason || 'Manual reserve release';

    const updated = await withTransaction(async (conn) => {
      const [rows] = await conn.query(
        `SELECT * FROM stock_reservations WHERE id = ? AND organization_id = ?`,
        [resId, orgId]
      );
      if (!rows.length) {
        const err = new Error('Reservation not found.');
        err.status = 404;
        throw err;
      }
      const r = rows[0];
      if (r.status !== 'ACTIVE') {
        const err = new Error(`Reservation is already ${r.status}.`);
        err.status = 400;
        throw err;
      }

      const targetStatus = req.body?.expired ? 'EXPIRED' : 'RELEASED';
      await conn.query(`UPDATE stock_reservations SET status = ?, notes = ? WHERE id = ?`, [
        targetStatus,
        reason,
        r.id
      ]);
      await conn.query(
        `UPDATE products SET reserved_stock = GREATEST(0, reserved_stock - ?) WHERE id = ? AND organization_id = ?`,
        [r.quantity, r.product_id, orgId]
      );
      await conn.query(
        `INSERT INTO stock_movements (
          organization_id, product_id, tender_id, document_id, movement_type,
          quantity_delta, reference_code, reason, created_by
        ) VALUES (?, ?, ?, ?, 'RESERVE_RELEASE', 0, ?, ?, ?)`,
        [orgId, r.product_id, r.tender_id, r.document_id, `RES-${r.id}`, reason, req.user.id]
      );

      await syncProductAlerts(conn, orgId, r.product_id);
      await recordAudit(conn, {
        organizationId: orgId,
        userId: req.user.id,
        entityType: 'RESERVATION',
        entityId: r.id,
        action: 'RELEASE_RESERVATION',
        beforeValue: { status: 'ACTIVE', quantity: r.quantity },
        afterValue: { status: targetStatus, reason }
      });

      const [out] = await conn.query(`SELECT * FROM stock_reservations WHERE id = ?`, [r.id]);
      return out[0];
    });

    res.json({ reservation: updated });
  })
);

router.get(
  '/serials',
  asyncHandler(async (req, res) => {
    const orgId = req.user.organization_id;
    const { status, product_id, search, zone } = req.query;

    let sql = `
      SELECT ps.*, p.sku, p.name AS product_name, t.tender_code, d.doc_number
      FROM product_serials ps
      JOIN products p ON p.id = ps.product_id
      LEFT JOIN tenders t ON t.id = ps.tender_id
      LEFT JOIN documents d ON d.id = ps.document_id
      WHERE ps.organization_id = ?
    `;
    const params = [orgId];

    if (status) {
      sql += ` AND ps.status = ?`;
      params.push(status);
    }
    if (product_id) {
      sql += ` AND ps.product_id = ?`;
      params.push(product_id);
    }
    if (zone) {
      sql += ` AND ps.location_zone = ?`;
      params.push(zone);
    }
    if (search) {
      sql += ` AND (ps.serial_number LIKE ? OR ps.barcode_value LIKE ? OR p.sku LIKE ? OR p.name LIKE ?)`;
      const like = `%${search.trim()}%`;
      params.push(like, like, like, like);
    }

    sql += ` ORDER BY ps.updated_at DESC, ps.id DESC`;
    const [serials] = await pool.query(sql, params);
    res.json({
      serials: serials.map((s) => ({
        ...s,
        allowed_next_states: SERIAL_TRANSITIONS[s.status] || []
      }))
    });
  })
);

router.get(
  '/serials/:id',
  asyncHandler(async (req, res) => {
    const orgId = req.user.organization_id;
    const [rows] = await pool.query(
      `SELECT ps.*, p.sku, p.name AS product_name, t.tender_code, d.doc_number
       FROM product_serials ps
       JOIN products p ON p.id = ps.product_id
       LEFT JOIN tenders t ON t.id = ps.tender_id
       LEFT JOIN documents d ON d.id = ps.document_id
       WHERE ps.id = ? AND ps.organization_id = ?`,
      [req.params.id, orgId]
    );
    if (!rows.length) {
      return res.status(404).json({ error: 'Serial not found.' });
    }
    const [events] = await pool.query(
      `SELECT se.*, u.full_name AS scanned_by_name, t.tender_code, d.doc_number
       FROM serial_events se
       LEFT JOIN users u ON u.id = se.scanned_by
       LEFT JOIN tenders t ON t.id = se.tender_id
       LEFT JOIN documents d ON d.id = se.document_id
       WHERE se.serial_id = ?
       ORDER BY se.created_at DESC, se.id DESC`,
      [req.params.id]
    );
    res.json({
      serial: {
        ...rows[0],
        allowed_next_states: SERIAL_TRANSITIONS[rows[0].status] || []
      },
      events
    });
  })
);

router.post(
  '/serials/scan',
  asyncHandler(async (req, res) => {
    const serial = await scanSerialTransition(req.user.organization_id, req.user.id, req.body);
    res.json({
      serial: {
        ...serial,
        allowed_next_states: SERIAL_TRANSITIONS[serial.status] || []
      }
    });
  })
);

router.post(
  '/reversals',
  asyncHandler(async (req, res) => {
    const reversal = await createImmutableReversal(req.user.organization_id, req.user.id, req.body);
    res.status(201).json({ reversal });
  })
);

router.get(
  '/rma',
  asyncHandler(async (req, res) => {
    const [cases] = await pool.query(
      `SELECT r.*, p.sku, p.name AS product_name, t.tender_code, d.doc_number,
              u1.full_name AS created_by_name, u2.full_name AS resolved_by_name
       FROM rma_cases r
       JOIN products p ON p.id = r.product_id
       LEFT JOIN tenders t ON t.id = r.tender_id
       LEFT JOIN documents d ON d.id = r.document_id
       LEFT JOIN users u1 ON u1.id = r.created_by
       LEFT JOIN users u2 ON u2.id = r.resolved_by
       WHERE r.organization_id = ?
       ORDER BY r.status = 'QUARANTINED' DESC, r.created_at DESC`,
      [req.user.organization_id]
    );
    res.json({ rma_cases: cases });
  })
);

router.post(
  '/rma',
  asyncHandler(async (req, res) => {
    const rma = await quarantineDefectiveStock(req.user.organization_id, req.user.id, req.body);
    res.status(201).json({ rma });
  })
);

router.post(
  '/rma/:id/resolve',
  asyncHandler(async (req, res) => {
    const rma = await resolveRmaCase(
      req.user.organization_id,
      req.user.id,
      Number(req.params.id),
      req.body
    );
    res.json({ rma });
  })
);

router.post(
  '/alerts/sync',
  asyncHandler(async (req, res) => {
    const orgId = req.user.organization_id;
    const channel = req.body?.channel || 'IN_APP';
    await withTransaction(async (conn) => {
      const [prods] = await conn.query(`SELECT id FROM products WHERE organization_id = ? AND is_active = 1`, [orgId]);
      for (const p of prods) {
        await syncProductAlerts(conn, orgId, p.id);
      }
      if (channel !== 'IN_APP') {
        await conn.query(
          `UPDATE stock_alerts SET notification_channel = ? WHERE organization_id = ? AND status = 'ACTIVE'`,
          [channel, orgId]
        );
      }
    });
    const data = await getInventoryOverview(orgId);
    res.json({ alerts: data.alerts, channel });
  })
);

router.post(
  '/alerts/:id/acknowledge',
  asyncHandler(async (req, res) => {
    await pool.query(
      `UPDATE stock_alerts SET status = 'ACKNOWLEDGED' WHERE id = ? AND organization_id = ?`,
      [req.params.id, req.user.organization_id]
    );
    res.json({ ok: true });
  })
);

export default router;
