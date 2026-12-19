import { pool, withTransaction } from '../config/db.js';
import {
  calculateDocumentTotals,
  canEditDocument,
  DOC_TYPES,
  getAllowedNextStates,
  validateConversion,
  validateTransition
} from './stateMachine.js';
import { nextSequenceNumber } from './sequenceService.js';
import { recordAudit } from './auditService.js';
import {
  applyChallanSerialTransition,
  applyFinalBillHardDeduction,
  applyQuotationApprovalReservation,
  releaseDocumentReservations
} from './inventoryService.js';

export class HttpError extends Error {
  constructor(status, message, details = null) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

function parseJsonSafe(val, fallback) {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'object') return val;
  try {
    return JSON.parse(val);
  } catch {
    return fallback;
  }
}

function formatDocumentRow(row) {
  if (!row) return null;
  return {
    ...row,
    hide_prices_on_print: Boolean(row.hide_prices_on_print),
    allowed_next_states: getAllowedNextStates(row.status)
  };
}

export async function getDocumentById(organizationId, documentId, conn = null) {
  const db = conn || pool;
  const [docs] = await db.query(
    `SELECT d.*,
            t.tender_code, t.title AS tender_title, t.status AS tender_status, t.client_id,
            c.name AS client_name, c.client_code, c.payment_terms AS client_payment_terms,
            c.billing_address, c.shipping_address, c.tax_id AS client_tax_id, c.credit_limit,
            src.doc_number AS source_doc_number, src.doc_type AS source_doc_type,
            u.full_name AS created_by_name
     FROM documents d
     JOIN tenders t ON t.id = d.tender_id
     JOIN clients c ON c.id = t.client_id
     LEFT JOIN documents src ON src.id = d.source_document_id
     LEFT JOIN users u ON u.id = d.created_by
     WHERE d.id = ? AND d.organization_id = ?`,
    [documentId, organizationId]
  );

  if (!docs.length) return null;
  const doc = formatDocumentRow(docs[0]);

  const [items] = await db.query(
    `SELECT * FROM document_items WHERE document_id = ? ORDER BY line_order ASC, id ASC`,
    [documentId]
  );

  doc.items = items.map((item) => ({
    ...item,
    serial_numbers: parseJsonSafe(item.serial_numbers_json, [])
  }));

  const [versions] = await db.query(
    `SELECT dv.id, dv.document_id, dv.version_number, dv.status, dv.change_summary,
            dv.snapshot_json, dv.created_at, u.full_name AS created_by_name
     FROM document_versions dv
     LEFT JOIN users u ON u.id = dv.created_by
     WHERE dv.document_id = ?
     ORDER BY dv.version_number DESC`,
    [documentId]
  );

  doc.versions = versions.map((v) => ({
    ...v,
    snapshot: parseJsonSafe(v.snapshot_json, null)
  }));

  const [children] = await db.query(
    `SELECT id, doc_number, doc_type, status, current_version, grand_total, created_at
     FROM documents
     WHERE source_document_id = ? AND organization_id = ?
     ORDER BY created_at ASC`,
    [documentId, organizationId]
  );
  doc.derived_documents = children;

  return doc;
}

function buildSnapshot(docRow, items) {
  return {
    doc_number: docRow.doc_number,
    doc_type: docRow.doc_type,
    status: docRow.status,
    current_version: docRow.current_version,
    tender_id: docRow.tender_id,
    subject: docRow.subject,
    issue_date: docRow.issue_date,
    due_date: docRow.due_date,
    valid_until: docRow.valid_until,
    dispatch_date: docRow.dispatch_date,
    vehicle_no: docRow.vehicle_no,
    driver_name: docRow.driver_name,
    recipient_name: docRow.recipient_name,
    delivery_address: docRow.delivery_address,
    payment_terms: docRow.payment_terms,
    po_reference: docRow.po_reference,
    payment_status: docRow.payment_status,
    hide_prices_on_print: Boolean(docRow.hide_prices_on_print),
    discount_type: docRow.discount_type,
    discount_value: docRow.discount_value,
    subtotal: docRow.subtotal,
    discount_total: docRow.discount_total,
    tax_total: docRow.tax_total,
    grand_total: docRow.grand_total,
    notes: docRow.notes,
    terms_conditions: docRow.terms_conditions,
    items: items.map((i) => ({
      line_order: i.line_order,
      product_id: i.product_id,
      sku: i.sku,
      product_name: i.product_name,
      description: i.description,
      unit: i.unit,
      quantity: i.quantity,
      unit_price: i.unit_price,
      discount_type: i.discount_type,
      discount_value: i.discount_value,
      tax_rate: i.tax_rate,
      line_subtotal: i.line_subtotal,
      line_discount: i.line_discount,
      line_tax: i.line_tax,
      line_total: i.line_total,
      serial_numbers: i.serial_numbers || []
    }))
  };
}

async function replaceDocumentItems(conn, documentId, computedItems) {
  await conn.query(`DELETE FROM document_items WHERE document_id = ?`, [documentId]);
  for (const item of computedItems) {
    await conn.query(
      `INSERT INTO document_items (
        document_id, line_order, product_id, sku, product_name, description, unit,
        quantity, unit_price, discount_type, discount_value, tax_rate,
        line_subtotal, line_discount, line_tax, line_total, serial_numbers_json, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        documentId,
        item.line_order,
        item.product_id,
        item.sku,
        item.product_name,
        item.description,
        item.unit,
        item.quantity,
        item.unit_price,
        item.discount_type,
        item.discount_value,
        item.tax_rate,
        item.line_subtotal,
        item.line_discount,
        item.line_tax,
        item.line_total,
        JSON.stringify(item.serial_numbers || []),
        item.notes
      ]
    );
  }
}

export async function createDocument(organizationId, userId, payload) {
  const docType = payload.doc_type;
  if (!DOC_TYPES.includes(docType)) {
    throw new HttpError(400, `Invalid document type: ${docType}`);
  }
  if (!payload.tender_id) {
    throw new HttpError(400, 'tender_id is required to link the document to a Tender/Project.');
  }
  if (!Array.isArray(payload.items) || payload.items.length === 0) {
    throw new HttpError(400, 'At least one line item is required.');
  }

  return withTransaction(async (conn) => {
    const [tenders] = await conn.query(
      `SELECT t.*, c.payment_terms AS client_payment_terms, c.shipping_address
       FROM tenders t JOIN clients c ON c.id = t.client_id
       WHERE t.id = ? AND t.organization_id = ?`,
      [payload.tender_id, organizationId]
    );
    if (!tenders.length) {
      throw new HttpError(404, 'Tender / Project not found.');
    }
    const tender = tenders[0];

    const docNumber = await nextSequenceNumber(conn, organizationId, docType);
    const totals = calculateDocumentTotals(
      payload.items,
      payload.discount_type || 'PERCENT',
      payload.discount_value || 0
    );

    const today = new Date().toISOString().slice(0, 10);
    const defaultValidUntil = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
    const defaultPaymentStatus = docType === 'BILL' ? payload.payment_status || 'UNPAID' : 'N/A';

    const [insertRes] = await conn.query(
      `INSERT INTO documents (
        organization_id, tender_id, source_document_id, doc_type, doc_number, status, current_version,
        subject, issue_date, due_date, valid_until, dispatch_date,
        vehicle_no, driver_name, recipient_name, delivery_address,
        payment_terms, po_reference, payment_status, hide_prices_on_print,
        discount_type, discount_value, subtotal, discount_total, tax_total, grand_total,
        notes, terms_conditions, created_by, updated_by
      ) VALUES (?, ?, ?, ?, ?, 'DRAFT', 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        organizationId,
        payload.tender_id,
        payload.source_document_id || null,
        docType,
        docNumber,
        payload.subject || `${docType} for ${tender.title}`,
        payload.issue_date || today,
        payload.due_date || null,
        docType === 'QUOTATION' ? payload.valid_until || defaultValidUntil : payload.valid_until || null,
        docType === 'CHALLAN' ? payload.dispatch_date || today : payload.dispatch_date || null,
        payload.vehicle_no || null,
        payload.driver_name || null,
        payload.recipient_name || null,
        payload.delivery_address || tender.shipping_address || null,
        payload.payment_terms || tender.client_payment_terms || 'Net 30',
        payload.po_reference || null,
        defaultPaymentStatus,
        docType === 'CHALLAN' ? (payload.hide_prices_on_print !== undefined ? (payload.hide_prices_on_print ? 1 : 0) : 1) : payload.hide_prices_on_print ? 1 : 0,
        payload.discount_type === 'FLAT' ? 'FLAT' : 'PERCENT',
        Number(payload.discount_value || 0),
        totals.subtotal,
        totals.discount_total,
        totals.tax_total,
        totals.grand_total,
        payload.notes || null,
        payload.terms_conditions || null,
        userId,
        userId
      ]
    );

    const documentId = insertRes.insertId;
    await replaceDocumentItems(conn, documentId, totals.items);

    const [docRows] = await conn.query(`SELECT * FROM documents WHERE id = ?`, [documentId]);
    const snapshot = buildSnapshot(docRows[0], totals.items);

    await conn.query(
      `INSERT INTO document_versions (document_id, version_number, status, change_summary, snapshot_json, created_by)
       VALUES (?, 1, 'DRAFT', ?, ?, ?)`,
      [documentId, payload.change_summary || `Initial ${docType} created (v1)`, JSON.stringify(snapshot), userId]
    );

    // Move tender from OPEN -> IN_PROGRESS when first document is created
    if (tender.status === 'OPEN') {
      await conn.query(`UPDATE tenders SET status = 'IN_PROGRESS' WHERE id = ?`, [tender.id]);
    }

    await recordAudit(conn, {
      organizationId,
      userId,
      entityType: 'DOCUMENT',
      entityId: documentId,
      action: 'CREATE_DOCUMENT',
      afterValue: snapshot
    });

    return getDocumentById(organizationId, documentId, conn);
  });
}

export async function updateDocumentVersion(organizationId, userId, documentId, payload) {
  return withTransaction(async (conn) => {
    const existing = await getDocumentById(organizationId, documentId, conn);
    if (!existing) throw new HttpError(404, 'Document not found.');

    if (!canEditDocument(existing.status)) {
      throw new HttpError(
        409,
        `Document ${existing.doc_number} is ${existing.status} and cannot be edited directly. Create a revision or convert it instead.`
      );
    }

    if (!Array.isArray(payload.items) || payload.items.length === 0) {
      throw new HttpError(400, 'Document must contain at least one line item.');
    }

    const beforeSnapshot = buildSnapshot(existing, existing.items);
    const nextVersion = existing.current_version + 1;
    const discountType = payload.discount_type ?? existing.discount_type;
    const discountValue = payload.discount_value ?? existing.discount_value;

    const totals = calculateDocumentTotals(payload.items, discountType, discountValue);

    await conn.query(
      `UPDATE documents SET
        current_version = ?,
        subject = ?,
        issue_date = ?,
        due_date = ?,
        valid_until = ?,
        dispatch_date = ?,
        vehicle_no = ?,
        driver_name = ?,
        recipient_name = ?,
        delivery_address = ?,
        payment_terms = ?,
        po_reference = ?,
        payment_status = ?,
        hide_prices_on_print = ?,
        discount_type = ?,
        discount_value = ?,
        subtotal = ?,
        discount_total = ?,
        tax_total = ?,
        grand_total = ?,
        notes = ?,
        terms_conditions = ?,
        updated_by = ?
      WHERE id = ?`,
      [
        nextVersion,
        payload.subject ?? existing.subject,
        payload.issue_date ?? existing.issue_date,
        payload.due_date !== undefined ? payload.due_date || null : existing.due_date,
        payload.valid_until !== undefined ? payload.valid_until || null : existing.valid_until,
        payload.dispatch_date !== undefined ? payload.dispatch_date || null : existing.dispatch_date,
        payload.vehicle_no !== undefined ? payload.vehicle_no : existing.vehicle_no,
        payload.driver_name !== undefined ? payload.driver_name : existing.driver_name,
        payload.recipient_name !== undefined ? payload.recipient_name : existing.recipient_name,
        payload.delivery_address !== undefined ? payload.delivery_address : existing.delivery_address,
        payload.payment_terms !== undefined ? payload.payment_terms : existing.payment_terms,
        payload.po_reference !== undefined ? payload.po_reference : existing.po_reference,
        payload.payment_status !== undefined ? payload.payment_status : existing.payment_status,
        payload.hide_prices_on_print !== undefined
          ? payload.hide_prices_on_print
            ? 1
            : 0
          : existing.hide_prices_on_print
          ? 1
          : 0,
        discountType === 'FLAT' ? 'FLAT' : 'PERCENT',
        Number(discountValue || 0),
        totals.subtotal,
        totals.discount_total,
        totals.tax_total,
        totals.grand_total,
        payload.notes !== undefined ? payload.notes : existing.notes,
        payload.terms_conditions !== undefined ? payload.terms_conditions : existing.terms_conditions,
        userId,
        documentId
      ]
    );

    await replaceDocumentItems(conn, documentId, totals.items);

    const [updatedRows] = await conn.query(`SELECT * FROM documents WHERE id = ?`, [documentId]);
    const afterSnapshot = buildSnapshot(updatedRows[0], totals.items);

    await conn.query(
      `INSERT INTO document_versions (document_id, version_number, status, change_summary, snapshot_json, created_by)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        documentId,
        nextVersion,
        updatedRows[0].status,
        payload.change_summary || `Saved revision v${nextVersion}`,
        JSON.stringify(afterSnapshot),
        userId
      ]
    );

    await recordAudit(conn, {
      organizationId,
      userId,
      entityType: 'DOCUMENT',
      entityId: documentId,
      action: 'UPDATE_VERSION',
      beforeValue: beforeSnapshot,
      afterValue: afterSnapshot
    });

    return getDocumentById(organizationId, documentId, conn);
  });
}

export async function transitionDocumentState(organizationId, userId, documentId, nextState, reason = '') {
  return withTransaction(async (conn) => {
    const existing = await getDocumentById(organizationId, documentId, conn);
    if (!existing) throw new HttpError(404, 'Document not found.');

    const check = validateTransition(existing.status, nextState);
    if (!check.valid) {
      throw new HttpError(400, check.reason);
    }

    const nextVersion = existing.current_version + 1;
    await conn.query(
      `UPDATE documents SET status = ?, current_version = ?, updated_by = ? WHERE id = ?`,
      [nextState, nextVersion, userId, documentId]
    );

    const [updatedRows] = await conn.query(`SELECT * FROM documents WHERE id = ?`, [documentId]);
    const snapshot = buildSnapshot(updatedRows[0], existing.items);

    const summary = reason
      ? `State changed: ${existing.status} -> ${nextState} (${reason})`
      : `State changed: ${existing.status} -> ${nextState}`;

    await conn.query(
      `INSERT INTO document_versions (document_id, version_number, status, change_summary, snapshot_json, created_by)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [documentId, nextVersion, nextState, summary, JSON.stringify(snapshot), userId]
    );

    // Sync Tender status & Sprint 2 Stage-Defined Stock Reservations / Hard Deductions
    if (existing.doc_type === 'QUOTATION' && nextState === 'APPROVED') {
      await conn.query(`UPDATE tenders SET status = 'WON' WHERE id = ? AND status IN ('OPEN','IN_PROGRESS')`, [
        existing.tender_id
      ]);
      await applyQuotationApprovalReservation(conn, organizationId, userId, existing);
    }
    if (existing.doc_type === 'QUOTATION' && nextState === 'CANCELLED' && existing.status === 'APPROVED') {
      await releaseDocumentReservations(conn, organizationId, userId, existing, 'RELEASED');
    }
    if (existing.doc_type === 'BILL' && nextState === 'FINALIZED') {
      await applyFinalBillHardDeduction(conn, organizationId, userId, existing);
    }
    if (existing.doc_type === 'CHALLAN' && (nextState === 'SENT' || nextState === 'FINALIZED')) {
      await applyChallanSerialTransition(conn, organizationId, userId, existing, nextState);
    }
    if (existing.doc_type === 'CHALLAN' && nextState === 'FINALIZED') {
      await conn.query(`UPDATE tenders SET status = 'FULFILLED' WHERE id = ? AND status != 'CANCELLED'`, [
        existing.tender_id
      ]);
    }

    await recordAudit(conn, {
      organizationId,
      userId,
      entityType: 'DOCUMENT',
      entityId: documentId,
      action: 'STATE_TRANSITION',
      beforeValue: { status: existing.status, version: existing.current_version },
      afterValue: { status: nextState, version: nextVersion, reason }
    });

    return getDocumentById(organizationId, documentId, conn);
  });
}

export async function convertDocument(organizationId, userId, sourceId, targetType, overrides = {}) {
  return withTransaction(async (conn) => {
    const sourceDoc = await getDocumentById(organizationId, sourceId, conn);
    if (!sourceDoc) throw new HttpError(404, 'Source document not found.');

    const check = validateConversion(sourceDoc, targetType);
    if (!check.valid) {
      throw new HttpError(400, check.reason);
    }

    const docNumber = await nextSequenceNumber(conn, organizationId, targetType);
    const today = new Date().toISOString().slice(0, 10);
    const defaultDue = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);

    const itemsPayload = sourceDoc.items.map((i) => ({
      product_id: i.product_id,
      sku: i.sku,
      product_name: i.product_name,
      description: i.description,
      unit: i.unit,
      quantity: i.quantity,
      unit_price: i.unit_price,
      discount_type: i.discount_type,
      discount_value: i.discount_value,
      tax_rate: i.tax_rate,
      serial_numbers: i.serial_numbers || [],
      notes: i.notes
    }));

    const totals = calculateDocumentTotals(
      itemsPayload,
      sourceDoc.discount_type,
      sourceDoc.discount_value
    );

    const [insertRes] = await conn.query(
      `INSERT INTO documents (
        organization_id, tender_id, source_document_id, doc_type, doc_number, status, current_version,
        subject, issue_date, due_date, valid_until, dispatch_date,
        vehicle_no, driver_name, recipient_name, delivery_address,
        payment_terms, po_reference, payment_status, hide_prices_on_print,
        discount_type, discount_value, subtotal, discount_total, tax_total, grand_total,
        notes, terms_conditions, created_by, updated_by
      ) VALUES (?, ?, ?, ?, ?, 'DRAFT', 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        organizationId,
        sourceDoc.tender_id,
        sourceDoc.id,
        targetType,
        docNumber,
        overrides.subject || `${targetType} converted from ${sourceDoc.doc_number}`,
        overrides.issue_date || today,
        targetType === 'BILL' ? overrides.due_date || defaultDue : null,
        null,
        targetType === 'CHALLAN' ? overrides.dispatch_date || today : null,
        overrides.vehicle_no || sourceDoc.vehicle_no || null,
        overrides.driver_name || sourceDoc.driver_name || null,
        overrides.recipient_name || sourceDoc.recipient_name || null,
        overrides.delivery_address || sourceDoc.delivery_address || sourceDoc.shipping_address || null,
        overrides.payment_terms || sourceDoc.payment_terms || 'Net 30',
        overrides.po_reference || sourceDoc.po_reference || null,
        targetType === 'BILL' ? 'UNPAID' : 'N/A',
        targetType === 'CHALLAN' ? 1 : 0,
        sourceDoc.discount_type,
        sourceDoc.discount_value,
        totals.subtotal,
        totals.discount_total,
        totals.tax_total,
        totals.grand_total,
        overrides.notes || sourceDoc.notes,
        overrides.terms_conditions || sourceDoc.terms_conditions,
        userId,
        userId
      ]
    );

    const newDocId = insertRes.insertId;
    await replaceDocumentItems(conn, newDocId, totals.items);

    const [newRows] = await conn.query(`SELECT * FROM documents WHERE id = ?`, [newDocId]);
    const snapshot = buildSnapshot(newRows[0], totals.items);

    await conn.query(
      `INSERT INTO document_versions (document_id, version_number, status, change_summary, snapshot_json, created_by)
       VALUES (?, 1, 'DRAFT', ?, ?, ?)`,
      [newDocId, `Converted from ${sourceDoc.doc_type} ${sourceDoc.doc_number}`, JSON.stringify(snapshot), userId]
    );

    await recordAudit(conn, {
      organizationId,
      userId,
      entityType: 'DOCUMENT',
      entityId: newDocId,
      action: 'CONVERT_DOCUMENT',
      beforeValue: { source_id: sourceDoc.id, source_number: sourceDoc.doc_number, source_type: sourceDoc.doc_type },
      afterValue: { new_id: newDocId, doc_number: docNumber, target_type: targetType }
    });

    return getDocumentById(organizationId, newDocId, conn);
  });
}

export async function getTenderDocumentTree(organizationId, tenderId) {
  const [docs] = await pool.query(
    `SELECT d.*,
      (SELECT COUNT(*) FROM document_versions dv WHERE dv.document_id = d.id) AS version_count,
      (SELECT COUNT(*) FROM document_items di WHERE di.document_id = d.id) AS item_count
     FROM documents d
     WHERE d.organization_id = ? AND d.tender_id = ?
     ORDER BY d.created_at ASC, d.id ASC`,
    [organizationId, tenderId]
  );

  const byId = new Map();
  const roots = [];

  for (const row of docs) {
    const formatted = formatDocumentRow(row);
    formatted.children = [];
    byId.set(formatted.id, formatted);
  }

  for (const doc of byId.values()) {
    if (doc.source_document_id && byId.has(doc.source_document_id)) {
      byId.get(doc.source_document_id).children.push(doc);
    } else {
      roots.push(doc);
    }
  }

  return { flat: Array.from(byId.values()), tree: roots };
}
