import { Router } from 'express';
import { pool, withTransaction } from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { HttpError } from '../services/documentService.js';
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
      SELECT c.*,
             p.name AS parent_client_name,
             (SELECT COUNT(*) FROM tenders t WHERE t.client_id = c.id) AS tender_count,
             (SELECT COUNT(*) FROM client_contacts cc WHERE cc.client_id = c.id) AS contact_count
      FROM clients c
      LEFT JOIN clients p ON p.id = c.parent_client_id
      WHERE c.organization_id = ?
    `;
    const params = [orgId];

    if (search) {
      sql += ` AND (c.name LIKE ? OR c.client_code LIKE ? OR c.industry LIKE ? OR c.tax_id LIKE ?)`;
      const like = `%${search}%`;
      params.push(like, like, like, like);
    }
    if (status) {
      sql += ` AND c.status = ?`;
      params.push(status);
    }

    sql += ` ORDER BY c.name ASC`;
    const [clients] = await pool.query(sql, params);

    const [contacts] = await pool.query(
      `SELECT cc.* FROM client_contacts cc
       JOIN clients c ON c.id = cc.client_id
       WHERE c.organization_id = ?
       ORDER BY cc.is_primary DESC, cc.id ASC`,
      [orgId]
    );

    const contactsByClient = new Map();
    for (const contact of contacts) {
      if (!contactsByClient.has(contact.client_id)) contactsByClient.set(contact.client_id, []);
      contactsByClient.get(contact.client_id).push(contact);
    }

    const enriched = clients.map((c) => ({
      ...c,
      contacts: contactsByClient.get(c.id) || []
    }));

    res.json({ clients: enriched });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const orgId = req.user.organization_id;
    const [rows] = await pool.query(
      `SELECT c.*, p.name AS parent_client_name
       FROM clients c
       LEFT JOIN clients p ON p.id = c.parent_client_id
       WHERE c.id = ? AND c.organization_id = ?`,
      [req.params.id, orgId]
    );
    if (!rows.length) throw new HttpError(404, 'Client not found.');

    const [contacts] = await pool.query(
      `SELECT * FROM client_contacts WHERE client_id = ? ORDER BY is_primary DESC, id ASC`,
      [req.params.id]
    );
    const [subsidiaries] = await pool.query(
      `SELECT id, client_code, name, client_type, status FROM clients WHERE parent_client_id = ?`,
      [req.params.id]
    );
    const [tenders] = await pool.query(
      `SELECT id, tender_code, title, status, created_at FROM tenders WHERE client_id = ? ORDER BY created_at DESC`,
      [req.params.id]
    );

    res.json({
      client: { ...rows[0], contacts, subsidiaries, tenders }
    });
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const orgId = req.user.organization_id;
    const {
      name,
      client_code,
      parent_client_id,
      client_type,
      industry,
      tax_id,
      payment_terms,
      credit_limit,
      billing_address,
      shipping_address,
      status,
      notes,
      contacts
    } = req.body;

    if (!name || !name.trim()) throw new HttpError(400, 'Client name is required.');

    const created = await withTransaction(async (conn) => {
      const code =
        (client_code && client_code.trim()) ||
        `CL-${Math.floor(1000 + Math.random() * 9000)}`;

      const [ins] = await conn.query(
        `INSERT INTO clients (
          organization_id, parent_client_id, client_code, name, client_type, industry,
          tax_id, payment_terms, credit_limit, billing_address, shipping_address, status, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          orgId,
          parent_client_id || null,
          code,
          name.trim(),
          client_type || 'ENTERPRISE',
          industry || null,
          tax_id || null,
          payment_terms || 'Net 30',
          Number(credit_limit || 0),
          billing_address || null,
          shipping_address || null,
          status || 'ACTIVE',
          notes || null
        ]
      );

      const clientId = ins.insertId;
      if (Array.isArray(contacts)) {
        for (const ct of contacts) {
          if (!ct.full_name) continue;
          await conn.query(
            `INSERT INTO client_contacts (client_id, full_name, designation, email, phone, is_primary)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [clientId, ct.full_name, ct.designation || null, ct.email || null, ct.phone || null, ct.is_primary ? 1 : 0]
          );
        }
      }

      await recordAudit(conn, {
        organizationId: orgId,
        userId: req.user.id,
        entityType: 'CLIENT',
        entityId: clientId,
        action: 'CREATE_CLIENT',
        afterValue: { name, code }
      });

      const [rows] = await conn.query(`SELECT * FROM clients WHERE id = ?`, [clientId]);
      const [ctRows] = await conn.query(`SELECT * FROM client_contacts WHERE client_id = ?`, [clientId]);
      return { ...rows[0], contacts: ctRows };
    });

    res.status(201).json({ client: created });
  })
);

router.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const orgId = req.user.organization_id;
    const clientId = Number(req.params.id);

    const updated = await withTransaction(async (conn) => {
      const [existing] = await conn.query(
        `SELECT * FROM clients WHERE id = ? AND organization_id = ?`,
        [clientId, orgId]
      );
      if (!existing.length) throw new HttpError(404, 'Client not found.');

      const b = req.body;
      if (b.parent_client_id && Number(b.parent_client_id) === clientId) {
        throw new HttpError(400, 'A client cannot be its own parent.');
      }

      await conn.query(
        `UPDATE clients SET
          parent_client_id = ?, client_code = ?, name = ?, client_type = ?, industry = ?,
          tax_id = ?, payment_terms = ?, credit_limit = ?, billing_address = ?,
          shipping_address = ?, status = ?, notes = ?
         WHERE id = ?`,
        [
          b.parent_client_id !== undefined ? b.parent_client_id || null : existing[0].parent_client_id,
          b.client_code ?? existing[0].client_code,
          b.name ?? existing[0].name,
          b.client_type ?? existing[0].client_type,
          b.industry !== undefined ? b.industry : existing[0].industry,
          b.tax_id !== undefined ? b.tax_id : existing[0].tax_id,
          b.payment_terms ?? existing[0].payment_terms,
          b.credit_limit !== undefined ? Number(b.credit_limit) : existing[0].credit_limit,
          b.billing_address !== undefined ? b.billing_address : existing[0].billing_address,
          b.shipping_address !== undefined ? b.shipping_address : existing[0].shipping_address,
          b.status ?? existing[0].status,
          b.notes !== undefined ? b.notes : existing[0].notes,
          clientId
        ]
      );

      if (Array.isArray(b.contacts)) {
        await conn.query(`DELETE FROM client_contacts WHERE client_id = ?`, [clientId]);
        for (const ct of b.contacts) {
          if (!ct.full_name) continue;
          await conn.query(
            `INSERT INTO client_contacts (client_id, full_name, designation, email, phone, is_primary)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [clientId, ct.full_name, ct.designation || null, ct.email || null, ct.phone || null, ct.is_primary ? 1 : 0]
          );
        }
      }

      const [rows] = await conn.query(`SELECT * FROM clients WHERE id = ?`, [clientId]);
      const [ctRows] = await conn.query(`SELECT * FROM client_contacts WHERE client_id = ?`, [clientId]);
      return { ...rows[0], contacts: ctRows };
    });

    res.json({ client: updated });
  })
);

export default router;
