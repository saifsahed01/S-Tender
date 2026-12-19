import { Router } from 'express';
import { pool, withTransaction } from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { getTenderDocumentTree, HttpError } from '../services/documentService.js';
import { nextSequenceNumber } from '../services/sequenceService.js';
import { recordAudit } from '../services/auditService.js';

const router = Router();
router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const orgId = req.user.organization_id;
    const search = (req.query.search || '').trim();
    const status = (req.query.status || '').trim();

    let sql = `
      SELECT t.*,
             c.name AS client_name, c.client_code, c.payment_terms,
             u.full_name AS assigned_to_name,
             (SELECT COUNT(*) FROM documents d WHERE d.tender_id = t.id) AS document_count,
             (SELECT COUNT(*) FROM documents d WHERE d.tender_id = t.id AND d.doc_type = 'QUOTATION') AS quote_count,
             (SELECT COUNT(*) FROM documents d WHERE d.tender_id = t.id AND d.doc_type = 'BILL') AS bill_count,
             (SELECT COUNT(*) FROM documents d WHERE d.tender_id = t.id AND d.doc_type = 'CHALLAN') AS challan_count,
             COALESCE((SELECT SUM(d.grand_total) FROM documents d WHERE d.tender_id = t.id AND d.doc_type = 'BILL' AND d.status != 'CANCELLED'), 0) AS billed_total
      FROM tenders t
      JOIN clients c ON c.id = t.client_id
      LEFT JOIN users u ON u.id = t.assigned_to
      WHERE t.organization_id = ?
    `;
    const params = [orgId];

    if (search) {
      sql += ` AND (t.tender_code LIKE ? OR t.title LIKE ? OR c.name LIKE ? OR t.reference_no LIKE ?)`;
      const like = `%${search}%`;
      params.push(like, like, like, like);
    }
    if (status) {
      sql += ` AND t.status = ?`;
      params.push(status);
    }

    sql += ` ORDER BY t.created_at DESC`;
    const [tenders] = await pool.query(sql, params);
    res.json({ tenders });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const orgId = req.user.organization_id;
    const [rows] = await pool.query(
      `SELECT t.*,
              c.name AS client_name, c.client_code, c.payment_terms, c.credit_limit,
              c.billing_address, c.shipping_address, c.tax_id AS client_tax_id,
              u.full_name AS assigned_to_name
       FROM tenders t
       JOIN clients c ON c.id = t.client_id
       LEFT JOIN users u ON u.id = t.assigned_to
       WHERE t.id = ? AND t.organization_id = ?`,
      [req.params.id, orgId]
    );
    if (!rows.length) throw new HttpError(404, 'Tender / Project not found.');

    const { flat, tree } = await getTenderDocumentTree(orgId, rows[0].id);
    res.json({
      tender: rows[0],
      documents: flat,
      document_tree: tree
    });
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const orgId = req.user.organization_id;
    const { title, client_id, reference_no, submission_deadline, notes, status } = req.body;

    if (!title || !client_id) {
      throw new HttpError(400, 'Tender title and client_id are required.');
    }

    const tender = await withTransaction(async (conn) => {
      const [clients] = await conn.query(
        `SELECT id FROM clients WHERE id = ? AND organization_id = ?`,
        [client_id, orgId]
      );
      if (!clients.length) throw new HttpError(404, 'Selected client not found.');

      const tenderCode = await nextSequenceNumber(conn, orgId, 'TENDER');
      const [ins] = await conn.query(
        `INSERT INTO tenders (
          organization_id, tender_code, title, client_id, status, reference_no,
          submission_deadline, notes, assigned_to, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          orgId,
          tenderCode,
          title.trim(),
          client_id,
          status || 'OPEN',
          reference_no || null,
          submission_deadline || null,
          notes || null,
          req.user.id,
          req.user.id
        ]
      );

      await recordAudit(conn, {
        organizationId: orgId,
        userId: req.user.id,
        entityType: 'TENDER',
        entityId: ins.insertId,
        action: 'CREATE_TENDER',
        afterValue: { tenderCode, title, client_id }
      });

      const [rows] = await conn.query(
        `SELECT t.*, c.name AS client_name, c.client_code
         FROM tenders t JOIN clients c ON c.id = t.client_id WHERE t.id = ?`,
        [ins.insertId]
      );
      return rows[0];
    });

    res.status(201).json({ tender });
  })
);

router.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const orgId = req.user.organization_id;
    const [existing] = await pool.query(
      `SELECT * FROM tenders WHERE id = ? AND organization_id = ?`,
      [req.params.id, orgId]
    );
    if (!existing.length) throw new HttpError(404, 'Tender not found.');

    const b = req.body;
    const cur = existing[0];
    await pool.query(
      `UPDATE tenders SET title = ?, status = ?, reference_no = ?, submission_deadline = ?, notes = ? WHERE id = ?`,
      [
        b.title ?? cur.title,
        b.status ?? cur.status,
        b.reference_no !== undefined ? b.reference_no : cur.reference_no,
        b.submission_deadline !== undefined ? b.submission_deadline || null : cur.submission_deadline,
        b.notes !== undefined ? b.notes : cur.notes,
        cur.id
      ]
    );

    const [rows] = await pool.query(
      `SELECT t.*, c.name AS client_name, c.client_code FROM tenders t JOIN clients c ON c.id = t.client_id WHERE t.id = ?`,
      [cur.id]
    );
    res.json({ tender: rows[0] });
  })
);

export default router;
