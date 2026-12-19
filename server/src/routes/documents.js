import { Router } from 'express';
import QRCode from 'qrcode';
import { pool, withTransaction } from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import {
  convertDocument,
  createDocument,
  getDocumentById,
  HttpError,
  transitionDocumentState,
  updateDocumentVersion
} from '../services/documentService.js';
import { generateDocumentPdfBuffer } from '../services/pdfService.js';
import { recordAudit } from '../services/auditService.js';

const router = Router();
router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const orgId = req.user.organization_id;
    const { doc_type, status, tender_id, search } = req.query;

    let sql = `
      SELECT d.*,
             t.tender_code, t.title AS tender_title,
             c.name AS client_name, c.client_code,
             src.doc_number AS source_doc_number,
             (SELECT COUNT(*) FROM document_versions dv WHERE dv.document_id = d.id) AS version_count
      FROM documents d
      JOIN tenders t ON t.id = d.tender_id
      JOIN clients c ON c.id = t.client_id
      LEFT JOIN documents src ON src.id = d.source_document_id
      WHERE d.organization_id = ?
    `;
    const params = [orgId];

    if (doc_type) {
      sql += ` AND d.doc_type = ?`;
      params.push(doc_type);
    }
    if (status) {
      sql += ` AND d.status = ?`;
      params.push(status);
    }
    if (tender_id) {
      sql += ` AND d.tender_id = ?`;
      params.push(tender_id);
    }
    if (search) {
      sql += ` AND (d.doc_number LIKE ? OR d.subject LIKE ? OR t.tender_code LIKE ? OR t.title LIKE ? OR c.name LIKE ?)`;
      const like = `%${search.trim()}%`;
      params.push(like, like, like, like, like);
    }

    sql += ` ORDER BY d.updated_at DESC, d.id DESC`;
    const [documents] = await pool.query(sql, params);
    res.json({ documents });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const doc = await getDocumentById(req.user.organization_id, Number(req.params.id));
    if (!doc) throw new HttpError(404, 'Document not found.');
    res.json({ document: doc });
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const doc = await createDocument(req.user.organization_id, req.user.id, req.body);
    res.status(201).json({ document: doc });
  })
);

router.put(
  '/:id',
  asyncHandler(async (req, res) => {
    const doc = await updateDocumentVersion(
      req.user.organization_id,
      req.user.id,
      Number(req.params.id),
      req.body
    );
    res.json({ document: doc });
  })
);

/**
 * Create a new editable DRAFT revision from an APPROVED document while preserving
 * the approved version in immutable document_versions history.
 */
router.post(
  '/:id/revise',
  asyncHandler(async (req, res) => {
    const orgId = req.user.organization_id;
    const docId = Number(req.params.id);

    const revised = await withTransaction(async (conn) => {
      const existing = await getDocumentById(orgId, docId, conn);
      if (!existing) throw new HttpError(404, 'Document not found.');

      if (existing.status === 'FINALIZED' || existing.status === 'CANCELLED') {
        throw new HttpError(
          400,
          `Cannot revise a ${existing.status} document. Convert or create a new document instead.`
        );
      }

      if (existing.status === 'DRAFT' || existing.status === 'SENT') {
        return existing;
      }

      const nextVersion = existing.current_version + 1;
      await conn.query(
        `UPDATE documents SET status = 'DRAFT', current_version = ?, updated_by = ? WHERE id = ?`,
        [nextVersion, req.user.id, docId]
      );

      const snapshot = {
        ...existing.versions[0]?.snapshot,
        status: 'DRAFT',
        current_version: nextVersion
      };

      await conn.query(
        `INSERT INTO document_versions (document_id, version_number, status, change_summary, snapshot_json, created_by)
         VALUES (?, ?, 'DRAFT', ?, ?, ?)`,
        [
          docId,
          nextVersion,
          req.body?.reason || `Opened revision v${nextVersion} from ${existing.status}`,
          JSON.stringify(snapshot),
          req.user.id
        ]
      );

      await recordAudit(conn, {
        organizationId: orgId,
        userId: req.user.id,
        entityType: 'DOCUMENT',
        entityId: docId,
        action: 'REOPEN_REVISION',
        beforeValue: { status: existing.status, version: existing.current_version },
        afterValue: { status: 'DRAFT', version: nextVersion }
      });

      return getDocumentById(orgId, docId, conn);
    });

    res.json({ document: revised });
  })
);

router.post(
  '/:id/transition',
  asyncHandler(async (req, res) => {
    const { next_state, reason } = req.body;
    if (!next_state) throw new HttpError(400, 'next_state is required.');

    const doc = await transitionDocumentState(
      req.user.organization_id,
      req.user.id,
      Number(req.params.id),
      next_state,
      reason || ''
    );
    res.json({ document: doc });
  })
);

router.post(
  '/:id/convert',
  asyncHandler(async (req, res) => {
    const { target_type, ...overrides } = req.body;
    if (!target_type) throw new HttpError(400, 'target_type (BILL or CHALLAN) is required.');

    const doc = await convertDocument(
      req.user.organization_id,
      req.user.id,
      Number(req.params.id),
      target_type,
      overrides
    );
    res.status(201).json({ document: doc });
  })
);

router.get(
  '/:id/qr',
  asyncHandler(async (req, res) => {
    const orgId = req.user.organization_id;
    const doc = await getDocumentById(orgId, Number(req.params.id));
    if (!doc) throw new HttpError(404, 'Document not found.');
    const [orgs] = await pool.query(`SELECT slug FROM organizations WHERE id = ?`, [orgId]);

    const payload = JSON.stringify({
      org: orgs[0]?.slug,
      tender: doc.tender_code,
      doc: doc.doc_number,
      type: doc.doc_type,
      ver: doc.current_version,
      status: doc.status
    });
    const qrDataUrl = await QRCode.toDataURL(payload, { margin: 1, width: 140 });
    res.json({ qrDataUrl });
  })
);

router.get(
  '/:id/pdf',
  asyncHandler(async (req, res) => {
    const orgId = req.user.organization_id;
    const doc = await getDocumentById(orgId, Number(req.params.id));
    if (!doc) throw new HttpError(404, 'Document not found.');

    const [orgs] = await pool.query(`SELECT * FROM organizations WHERE id = ?`, [orgId]);
    const org = orgs[0];

    const includeSerialManifest = req.query.manifest !== '0';
    const hidePrices =
      req.query.hidePrices !== undefined ? req.query.hidePrices === '1' : doc.hide_prices_on_print;

    const buffer = await generateDocumentPdfBuffer(doc, org, {
      includeSerialManifest,
      hidePrices
    });

    const disposition = req.query.download === '1' ? 'attachment' : 'inline';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `${disposition}; filename="${doc.doc_number}-v${doc.current_version}.pdf"`
    );
    res.send(buffer);
  })
);

export default router;
