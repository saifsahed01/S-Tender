import { pool, withTransaction } from '../config/db.js';
import { nextSequenceNumber } from './sequenceService.js';
import { recordAudit } from './auditService.js';

export const SERIAL_STATES = [
  'RECEIVED',
  'RESERVED',
  'ALLOCATED',
  'DISPATCHED',
  'INSTALLED',
  'RETURNED',
  'DEFECTIVE',
  'WRITTEN_OFF'
];

export const SERIAL_TRANSITIONS = Object.freeze({
  RECEIVED: ['RESERVED', 'ALLOCATED', 'DISPATCHED', 'DEFECTIVE'],
  RESERVED: ['ALLOCATED', 'RECEIVED', 'DEFECTIVE'],
  ALLOCATED: ['DISPATCHED', 'RETURNED', 'DEFECTIVE'],
  DISPATCHED: ['INSTALLED', 'RETURNED', 'DEFECTIVE'],
  INSTALLED: ['RETURNED', 'DEFECTIVE'],
  RETURNED: ['RECEIVED', 'RESERVED', 'DEFECTIVE'],
  DEFECTIVE: ['RECEIVED', 'WRITTEN_OFF'],
  WRITTEN_OFF: []
});

export function validateSerialTransition(fromState, toState) {
  if (!SERIAL_STATES.includes(toState)) {
    return { valid: false, reason: `Invalid serial status: ${toState}` };
  }
  if (fromState === toState) return { valid: true };
  const allowed = SERIAL_TRANSITIONS[fromState] || [];
  if (!allowed.includes(toState)) {
    return {
      valid: false,
      reason: `Cannot move serial from ${fromState} to ${toState}. Allowed: ${allowed.join(', ') || 'none'}`
    };
  }
  return { valid: true };
}

function zoneForSerialStatus(status) {
  switch (status) {
    case 'RESERVED':
    case 'ALLOCATED':
      return 'TENDER_STAGING';
    case 'DISPATCHED':
    case 'INSTALLED':
      return 'CLIENT_SITE';
    case 'DEFECTIVE':
      return 'DEFECTIVE_QUARANTINE';
    case 'WRITTEN_OFF':
      return 'VENDOR_RMA';
    default:
      return 'MAIN_WAREHOUSE';
  }
}

export async function syncProductAlerts(conn, organizationId, productId) {
  const [prodRows] = await conn.query(
    `SELECT id, sku, name, stock_on_hand, reserved_stock, min_stock_threshold, max_stock_threshold
     FROM products WHERE id = ? AND organization_id = ?`,
    [productId, organizationId]
  );
  if (!prodRows.length) return;
  const p = prodRows[0];

  const atp = Number(p.stock_on_hand) - Number(p.reserved_stock);

  // Open quotation demand (DRAFT or SENT quotes not yet approved/reserved)
  const [demandRows] = await conn.query(
    `SELECT COALESCE(SUM(di.quantity), 0) AS open_demand
     FROM document_items di
     JOIN documents d ON d.id = di.document_id
     WHERE d.organization_id = ? AND d.doc_type = 'QUOTATION' AND d.status IN ('DRAFT','SENT')
       AND di.product_id = ?`,
    [organizationId, productId]
  );
  const openDemand = Number(demandRows[0]?.open_demand || 0);

  // 30-day outgoing velocity
  const [velRows] = await conn.query(
    `SELECT COALESCE(SUM(ABS(quantity_delta)), 0) AS outgoing_30d
     FROM stock_movements
     WHERE organization_id = ? AND product_id = ? AND movement_type = 'HARD_DEDUCT'
       AND created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)`,
    [organizationId, productId]
  );
  const outgoing30d = Number(velRows[0]?.outgoing_30d || 0);

  const targetLevel = Math.max(Number(p.max_stock_threshold || 40), Number(p.min_stock_threshold) + openDemand + Math.ceil(outgoing30d * 0.5));
  const suggestedReorder = Math.max(0, Math.ceil(targetLevel - atp));

  const isCritical = atp <= 0;
  const isLow = atp <= Number(p.min_stock_threshold) || atp < openDemand;

  if (!isLow) {
    await conn.query(
      `UPDATE stock_alerts SET status = 'RESOLVED', resolved_at = NOW()
       WHERE organization_id = ? AND product_id = ? AND status IN ('ACTIVE', 'ACKNOWLEDGED')`,
      [organizationId, productId]
    );
    return;
  }

  const alertType = isCritical ? 'OUT_OF_STOCK' : atp < openDemand ? 'RESERVE_DEFICIT' : 'LOW_STOCK';
  const severity = isCritical ? 'CRITICAL' : 'WARNING';
  const payload = {
    sku: p.sku,
    product_name: p.name,
    on_hand: p.stock_on_hand,
    reserved: p.reserved_stock,
    atp,
    open_quotation_demand: openDemand,
    velocity_30d: outgoing30d,
    suggested_reorder_qty: suggestedReorder
  };

  const [existing] = await conn.query(
    `SELECT id FROM stock_alerts WHERE organization_id = ? AND product_id = ? AND status IN ('ACTIVE', 'ACKNOWLEDGED') LIMIT 1`,
    [organizationId, productId]
  );

  if (existing.length) {
    await conn.query(
      `UPDATE stock_alerts SET alert_type = ?, severity = ?, current_atp = ?, min_threshold = ?,
       suggested_reorder_qty = ?, notification_payload = ? WHERE id = ?`,
      [alertType, severity, atp, p.min_stock_threshold, suggestedReorder, JSON.stringify(payload), existing[0].id]
    );
  } else {
    await conn.query(
      `INSERT INTO stock_alerts (
        organization_id, product_id, alert_type, severity, current_atp, min_threshold,
        suggested_reorder_qty, status, notification_channel, notification_payload
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', 'IN_APP', ?)`,
      [organizationId, productId, alertType, severity, atp, p.min_stock_threshold, suggestedReorder, JSON.stringify(payload)]
    );
  }
}

async function moveSerialLifecycle(conn, organizationId, userId, serialNumber, toStatus, { tenderId = null, documentId = null, notes = '' } = {}) {
  const cleanSn = String(serialNumber).trim();
  if (!cleanSn) return;

  const [rows] = await conn.query(
    `SELECT * FROM product_serials WHERE organization_id = ? AND serial_number = ?`,
    [organizationId, cleanSn]
  );
  if (!rows.length) return;
  const serial = rows[0];
  if (serial.status === 'DEFECTIVE' || serial.status === 'WRITTEN_OFF') return;
  if (serial.status === toStatus && serial.document_id === documentId) return;

  const toZone = zoneForSerialStatus(toStatus);
  await conn.query(
    `UPDATE product_serials SET status = ?, location_zone = ?, tender_id = ?, document_id = ? WHERE id = ?`,
    [toStatus, toZone, tenderId, documentId, serial.id]
  );

  await conn.query(
    `INSERT INTO serial_events (
      serial_id, organization_id, from_status, to_status, from_zone, to_zone,
      tender_id, document_id, notes, scanned_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      serial.id,
      organizationId,
      serial.status,
      toStatus,
      serial.location_zone,
      toZone,
      tenderId,
      documentId,
      notes || `Lifecycle transition to ${toStatus}`,
      userId
    ]
  );
}

/**
 * 2.1 Soft-reserve stock when a Quotation transitions to APPROVED.
 */
export async function applyQuotationApprovalReservation(conn, organizationId, userId, doc) {
  let expiresAt = null;
  if (doc.valid_until) {
    const d = doc.valid_until instanceof Date ? doc.valid_until : new Date(doc.valid_until);
    expiresAt = Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
  }

  for (const item of doc.items) {
    if (!item.product_id || Number(item.quantity) <= 0) continue;
    const qty = Number(item.quantity);

    await conn.query(
      `INSERT INTO stock_reservations (
        organization_id, tender_id, document_id, product_id, quantity,
        reservation_type, status, expires_at, notes, created_by
      ) VALUES (?, ?, ?, ?, ?, 'SOFT_RESERVE', 'ACTIVE', ?, ?, ?)`,
      [organizationId, doc.tender_id, doc.id, item.product_id, qty, expiresAt, `Soft-reserved on ${doc.doc_number} approval`, userId]
    );

    await conn.query(
      `UPDATE products SET reserved_stock = reserved_stock + ? WHERE id = ? AND organization_id = ?`,
      [qty, item.product_id, organizationId]
    );

    await conn.query(
      `INSERT INTO stock_movements (
        organization_id, product_id, tender_id, document_id, movement_type,
        quantity_delta, reference_code, reason, created_by
      ) VALUES (?, ?, ?, ?, 'SOFT_RESERVE', 0, ?, ?, ?)`,
      [organizationId, item.product_id, doc.tender_id, doc.id, doc.doc_number, `Soft-reserve ${qty} unit(s) on Quotation approval`, userId]
    );

    for (const sn of item.serial_numbers || []) {
      await moveSerialLifecycle(conn, organizationId, userId, sn, 'RESERVED', {
        tenderId: doc.tender_id,
        documentId: doc.id,
        notes: `Soft-reserved for ${doc.doc_number}`
      });
    }

    await syncProductAlerts(conn, organizationId, item.product_id);
  }
}

/**
 * 2.1 Release soft-reserves on Quotation cancellation or expiry.
 */
export async function releaseDocumentReservations(conn, organizationId, userId, doc, releaseStatus = 'RELEASED') {
  const [resRows] = await conn.query(
    `SELECT * FROM stock_reservations WHERE document_id = ? AND organization_id = ? AND status = 'ACTIVE'`,
    [doc.id, organizationId]
  );

  for (const r of resRows) {
    await conn.query(`UPDATE stock_reservations SET status = ? WHERE id = ?`, [releaseStatus, r.id]);
    await conn.query(
      `UPDATE products SET reserved_stock = GREATEST(0, reserved_stock - ?) WHERE id = ? AND organization_id = ?`,
      [r.quantity, r.product_id, organizationId]
    );
    await conn.query(
      `INSERT INTO stock_movements (
        organization_id, product_id, tender_id, document_id, movement_type,
        quantity_delta, reference_code, reason, created_by
      ) VALUES (?, ?, ?, ?, 'RESERVE_RELEASE', 0, ?, ?, ?)`,
      [organizationId, r.product_id, doc.tender_id, doc.id, doc.doc_number, `Released ${r.quantity} reserved unit(s) (${releaseStatus})`, userId]
    );
    await syncProductAlerts(conn, organizationId, r.product_id);
  }

  // Release any RESERVED serials tied to this document
  const [serials] = await conn.query(
    `SELECT serial_number FROM product_serials WHERE document_id = ? AND organization_id = ? AND status = 'RESERVED'`,
    [doc.id, organizationId]
  );
  for (const s of serials) {
    await moveSerialLifecycle(conn, organizationId, userId, s.serial_number, 'RECEIVED', {
      tenderId: null,
      documentId: null,
      notes: `Released from ${doc.doc_number} (${releaseStatus})`
    });
  }
}

/**
 * 2.1 Hard-deduct physical stock when a BILL transitions to FINALIZED.
 */
export async function applyFinalBillHardDeduction(conn, organizationId, userId, doc) {
  for (const item of doc.items) {
    if (!item.product_id || Number(item.quantity) <= 0) continue;
    const qty = Number(item.quantity);

    // Consume matching active soft-reserve from source quote or same tender
    let remainingToRelease = qty;
    const [activeRes] = await conn.query(
      `SELECT * FROM stock_reservations
       WHERE organization_id = ? AND product_id = ? AND status = 'ACTIVE'
         AND (document_id = ? OR tender_id = ?)
       ORDER BY (document_id = ?) DESC, id ASC`,
      [organizationId, item.product_id, doc.source_document_id || 0, doc.tender_id, doc.source_document_id || 0]
    );

    for (const r of activeRes) {
      if (remainingToRelease <= 0) break;
      const take = Math.min(remainingToRelease, Number(r.quantity));
      if (take >= Number(r.quantity)) {
        await conn.query(`UPDATE stock_reservations SET status = 'CONSUMED' WHERE id = ?`, [r.id]);
      } else {
        await conn.query(`UPDATE stock_reservations SET quantity = quantity - ? WHERE id = ?`, [take, r.id]);
      }
      await conn.query(
        `UPDATE products SET reserved_stock = GREATEST(0, reserved_stock - ?) WHERE id = ? AND organization_id = ?`,
        [take, item.product_id, organizationId]
      );
      remainingToRelease -= take;
    }

    // Hard deduct physical inventory
    await conn.query(
      `UPDATE products SET stock_on_hand = stock_on_hand - ? WHERE id = ? AND organization_id = ?`,
      [qty, item.product_id, organizationId]
    );

    const [pRow] = await conn.query(`SELECT cost_price FROM products WHERE id = ?`, [item.product_id]);
    await conn.query(
      `INSERT INTO stock_movements (
        organization_id, product_id, tender_id, document_id, movement_type,
        quantity_delta, unit_cost, reference_code, reason, created_by
      ) VALUES (?, ?, ?, ?, 'HARD_DEDUCT', ?, ?, ?, ?, ?)`,
      [
        organizationId,
        item.product_id,
        doc.tender_id,
        doc.id,
        -qty,
        Number(pRow[0]?.cost_price || 0),
        doc.doc_number,
        `Hard stock deduction on Final Bill ${doc.doc_number}`,
        userId
      ]
    );

    for (const sn of item.serial_numbers || []) {
      await moveSerialLifecycle(conn, organizationId, userId, sn, 'ALLOCATED', {
        tenderId: doc.tender_id,
        documentId: doc.id,
        notes: `Allocated on Final Bill ${doc.doc_number}`
      });
    }

    await syncProductAlerts(conn, organizationId, item.product_id);
  }
}

export async function applyChallanSerialTransition(conn, organizationId, userId, doc, nextState) {
  const targetSerialState =
    nextState === 'SENT' ? 'DISPATCHED' : nextState === 'FINALIZED' ? 'INSTALLED' : null;
  if (!targetSerialState) return;

  for (const item of doc.items) {
    for (const sn of item.serial_numbers || []) {
      await moveSerialLifecycle(conn, organizationId, userId, sn, targetSerialState, {
        tenderId: doc.tender_id,
        documentId: doc.id,
        notes: `Challan ${doc.doc_number} -> ${nextState}`
      });
    }
  }
}

export async function receiveStockAndSerials(organizationId, userId, payload) {
  const { product_id, quantity, serial_numbers = [], batch_ref = '', notes = '' } = payload;
  if (!product_id || Number(quantity) <= 0) {
    const err = new Error('product_id and positive quantity are required.');
    err.status = 400;
    throw err;
  }

  return withTransaction(async (conn) => {
    const [pRows] = await conn.query(
      `SELECT * FROM products WHERE id = ? AND organization_id = ?`,
      [product_id, organizationId]
    );
    if (!pRows.length) {
      const err = new Error('Product not found.');
      err.status = 404;
      throw err;
    }

    const qty = Number(quantity);
    await conn.query(
      `UPDATE products SET stock_on_hand = stock_on_hand + ? WHERE id = ? AND organization_id = ?`,
      [qty, product_id, organizationId]
    );

    await conn.query(
      `INSERT INTO stock_movements (
        organization_id, product_id, movement_type, quantity_delta, unit_cost,
        reference_code, reason, created_by
      ) VALUES (?, ?, 'STOCK_IN', ?, ?, ?, ?, ?)`,
      [
        organizationId,
        product_id,
        qty,
        Number(pRows[0].cost_price || 0),
        batch_ref || 'WH-RECEIPT',
        notes || `Received ${qty} ${pRows[0].unit} into main warehouse`,
        userId
      ]
    );

    const cleanSerials = serial_numbers.map((s) => String(s).trim()).filter(Boolean);
    for (const sn of cleanSerials) {
      const [ins] = await conn.query(
        `INSERT INTO product_serials (
          organization_id, product_id, serial_number, barcode_value, status,
          location_zone, batch_ref, notes
        ) VALUES (?, ?, ?, ?, 'RECEIVED', 'MAIN_WAREHOUSE', ?, ?)`,
        [organizationId, product_id, sn, sn, batch_ref || null, notes || 'Warehouse receipt']
      );
      await conn.query(
        `INSERT INTO serial_events (
          serial_id, organization_id, from_status, to_status, from_zone, to_zone, notes, scanned_by
        ) VALUES (?, ?, NULL, 'RECEIVED', NULL, 'MAIN_WAREHOUSE', ?, ?)`,
        [ins.insertId, organizationId, notes || 'Initial barcode/serial registration', userId]
      );
    }

    await syncProductAlerts(conn, organizationId, product_id);
    await recordAudit(conn, {
      organizationId,
      userId,
      entityType: 'PRODUCT',
      entityId: product_id,
      action: 'STOCK_RECEIPT',
      afterValue: { quantity: qty, serials_added: cleanSerials.length, batch_ref }
    });

    const [updated] = await conn.query(`SELECT * FROM products WHERE id = ?`, [product_id]);
    return updated[0];
  });
}

export async function scanSerialTransition(organizationId, userId, payload) {
  const { serial_number, next_status, tender_id = null, document_id = null, notes = '' } = payload;
  if (!serial_number || !next_status) {
    const err = new Error('serial_number and next_status are required.');
    err.status = 400;
    throw err;
  }

  return withTransaction(async (conn) => {
    const [rows] = await conn.query(
      `SELECT * FROM product_serials WHERE organization_id = ? AND serial_number = ?`,
      [organizationId, serial_number.trim()]
    );
    if (!rows.length) {
      const err = new Error(`Serial number "${serial_number}" not found.`);
      err.status = 404;
      throw err;
    }

    const serial = rows[0];
    const check = validateSerialTransition(serial.status, next_status);
    if (!check.valid) {
      const err = new Error(check.reason);
      err.status = 400;
      throw err;
    }

    const toZone = zoneForSerialStatus(next_status);
    await conn.query(
      `UPDATE product_serials SET status = ?, location_zone = ?, tender_id = ?, document_id = ? WHERE id = ?`,
      [
        next_status,
        toZone,
        tender_id !== undefined ? tender_id : serial.tender_id,
        document_id !== undefined ? document_id : serial.document_id,
        serial.id
      ]
    );

    await conn.query(
      `INSERT INTO serial_events (
        serial_id, organization_id, from_status, to_status, from_zone, to_zone,
        tender_id, document_id, notes, scanned_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        serial.id,
        organizationId,
        serial.status,
        next_status,
        serial.location_zone,
        toZone,
        tender_id || serial.tender_id,
        document_id || serial.document_id,
        notes || `Barcode scan: ${serial.status} -> ${next_status}`,
        userId
      ]
    );

    if (next_status === 'DEFECTIVE' && serial.status !== 'DEFECTIVE') {
      await conn.query(
        `UPDATE products SET stock_on_hand = GREATEST(0, stock_on_hand - 1), defective_stock = defective_stock + 1 WHERE id = ?`,
        [serial.product_id]
      );
      await syncProductAlerts(conn, organizationId, serial.product_id);
    }

    await recordAudit(conn, {
      organizationId,
      userId,
      entityType: 'SERIAL',
      entityId: serial.id,
      action: 'SCAN_TRANSITION',
      beforeValue: { status: serial.status, zone: serial.location_zone },
      afterValue: { status: next_status, zone: toZone, notes }
    });

    const [updated] = await conn.query(`SELECT * FROM product_serials WHERE id = ?`, [serial.id]);
    return updated[0];
  });
}

/**
 * 2.3 Immutable Stock & Financial Reversal (never deletes original transactions).
 */
export async function createImmutableReversal(organizationId, userId, payload) {
  const { document_id, reversal_type = 'SALES_RETURN', reason, items } = payload;
  if (!document_id || !reason || !Array.isArray(items) || items.length === 0) {
    const err = new Error('document_id, reason, and at least one return line item are required.');
    err.status = 400;
    throw err;
  }

  return withTransaction(async (conn) => {
    const [docRows] = await conn.query(
      `SELECT * FROM documents WHERE id = ? AND organization_id = ?`,
      [document_id, organizationId]
    );
    if (!docRows.length) {
      const err = new Error('Target document not found.');
      err.status = 404;
      throw err;
    }
    const doc = docRows[0];
    if (doc.doc_type !== 'BILL' || doc.status !== 'FINALIZED') {
      const err = new Error('Immutable stock reversals can only be issued against FINALIZED Bills.');
      err.status = 400;
      throw err;
    }

    const reversalNumber = await nextSequenceNumber(conn, organizationId, 'REVERSAL');
    let creditAmount = 0;
    const processedItems = [];

    for (const item of items) {
      const qty = Math.max(0, Number(item.quantity || 0));
      if (!item.product_id || qty <= 0) continue;
      const condition = item.condition === 'DEFECTIVE' ? 'DEFECTIVE' : 'GOOD';
      const unitRefund = Number(item.unit_price || 0);
      const lineCredit = Math.round((qty * unitRefund + Number.EPSILON) * 100) / 100;
      creditAmount = Math.round((creditAmount + lineCredit + Number.EPSILON) * 100) / 100;
      const serials = Array.isArray(item.serial_numbers)
        ? item.serial_numbers.map((s) => String(s).trim()).filter(Boolean)
        : [];

      if (condition === 'GOOD') {
        await conn.query(
          `UPDATE products SET stock_on_hand = stock_on_hand + ? WHERE id = ? AND organization_id = ?`,
          [qty, item.product_id, organizationId]
        );
        await conn.query(
          `INSERT INTO stock_movements (
            organization_id, product_id, tender_id, document_id, movement_type,
            quantity_delta, reference_code, reason, is_reversal, created_by
          ) VALUES (?, ?, ?, ?, 'REVERSAL_RETURN', ?, ?, ?, 1, ?)`,
          [organizationId, item.product_id, doc.tender_id, doc.id, qty, reversalNumber, `${reversal_type}: ${reason}`, userId]
        );
        for (const sn of serials) {
          await moveSerialLifecycle(conn, organizationId, userId, sn, 'RETURNED', {
            tenderId: doc.tender_id,
            documentId: doc.id,
            notes: `Returned in good condition (${reversalNumber})`
          });
        }
      } else {
        // Route defective returned units directly into isolated quarantine
        await conn.query(
          `UPDATE products SET defective_stock = defective_stock + ? WHERE id = ? AND organization_id = ?`,
          [qty, item.product_id, organizationId]
        );
        await conn.query(
          `INSERT INTO stock_movements (
            organization_id, product_id, tender_id, document_id, movement_type,
            quantity_delta, reference_code, reason, is_reversal, created_by
          ) VALUES (?, ?, ?, ?, 'DEFECTIVE_ISOLATE', 0, ?, ?, 1, ?)`,
          [organizationId, item.product_id, doc.tender_id, doc.id, reversalNumber, `Defective return isolated: ${reason}`, userId]
        );

        const rmaNo = await nextSequenceNumber(conn, organizationId, 'RMA');
        await conn.query(
          `INSERT INTO rma_cases (
            organization_id, rma_number, product_id, serial_number, tender_id, document_id,
            quantity, reason_code, status, evidence_note, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'FIELD_FAILURE', 'QUARANTINED', ?, ?)`,
          [organizationId, rmaNo, item.product_id, serials[0] || null, doc.tender_id, doc.id, qty, reason, userId]
        );

        for (const sn of serials) {
          await moveSerialLifecycle(conn, organizationId, userId, sn, 'DEFECTIVE', {
            tenderId: doc.tender_id,
            documentId: doc.id,
            notes: `Isolated as defective via ${reversalNumber}`
          });
        }
      }

      await syncProductAlerts(conn, organizationId, item.product_id);
      processedItems.push({ ...item, quantity: qty, condition, line_credit: lineCredit, serial_numbers: serials });
    }

    const [ins] = await conn.query(
      `INSERT INTO stock_reversals (
        organization_id, reversal_number, tender_id, document_id, reversal_type,
        reason, financial_credit_amount, items_json, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        organizationId,
        reversalNumber,
        doc.tender_id,
        doc.id,
        reversal_type,
        reason,
        creditAmount,
        JSON.stringify(processedItems),
        userId
      ]
    );

    await recordAudit(conn, {
      organizationId,
      userId,
      entityType: 'STOCK_REVERSAL',
      entityId: ins.insertId,
      action: 'CREATE_IMMUTABLE_REVERSAL',
      beforeValue: { doc_number: doc.doc_number, grand_total: doc.grand_total },
      afterValue: { reversal_number: reversalNumber, financial_credit_amount: creditAmount, items: processedItems }
    });

    const [rows] = await conn.query(`SELECT * FROM stock_reversals WHERE id = ?`, [ins.insertId]);
    return rows[0];
  });
}

/**
 * 2.4 Quarantine defective stock & manage RMA resolution.
 */
export async function quarantineDefectiveStock(organizationId, userId, payload) {
  const {
    product_id,
    serial_number = null,
    quantity = 1,
    reason_code = 'FIELD_FAILURE',
    vendor_name = '',
    evidence_url = '',
    evidence_note = ''
  } = payload;

  if (!product_id || Number(quantity) <= 0) {
    const err = new Error('product_id and positive quantity are required.');
    err.status = 400;
    throw err;
  }

  return withTransaction(async (conn) => {
    const [pRows] = await conn.query(
      `SELECT * FROM products WHERE id = ? AND organization_id = ?`,
      [product_id, organizationId]
    );
    if (!pRows.length) {
      const err = new Error('Product not found.');
      err.status = 404;
      throw err;
    }

    const qty = Number(quantity);
    let serialId = null;
    if (serial_number) {
      const [sRows] = await conn.query(
        `SELECT * FROM product_serials WHERE organization_id = ? AND serial_number = ?`,
        [organizationId, serial_number.trim()]
      );
      if (sRows.length) {
        serialId = sRows[0].id;
        await moveSerialLifecycle(conn, organizationId, userId, serial_number.trim(), 'DEFECTIVE', {
          notes: `Quarantined (${reason_code}): ${evidence_note}`
        });
      }
    }

    await conn.query(
      `UPDATE products
       SET stock_on_hand = GREATEST(0, stock_on_hand - ?),
           defective_stock = defective_stock + ?
       WHERE id = ? AND organization_id = ?`,
      [qty, qty, product_id, organizationId]
    );

    const rmaNo = await nextSequenceNumber(conn, organizationId, 'RMA');
    await conn.query(
      `INSERT INTO stock_movements (
        organization_id, product_id, movement_type, quantity_delta,
        reference_code, reason, created_by
      ) VALUES (?, ?, 'DEFECTIVE_ISOLATE', ?, ?, ?, ?)`,
      [organizationId, product_id, -qty, rmaNo, `Isolated ${qty} defective unit(s): ${reason_code}`, userId]
    );

    const [ins] = await conn.query(
      `INSERT INTO rma_cases (
        organization_id, rma_number, product_id, serial_id, serial_number,
        quantity, reason_code, status, vendor_name, evidence_url, evidence_note, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'QUARANTINED', ?, ?, ?, ?)`,
      [
        organizationId,
        rmaNo,
        product_id,
        serialId,
        serial_number || null,
        qty,
        reason_code,
        vendor_name || null,
        evidence_url || null,
        evidence_note || null,
        userId
      ]
    );

    await syncProductAlerts(conn, organizationId, product_id);
    await recordAudit(conn, {
      organizationId,
      userId,
      entityType: 'RMA',
      entityId: ins.insertId,
      action: 'ISOLATE_DEFECTIVE',
      afterValue: { rma_number: rmaNo, product_id, quantity: qty, reason_code, serial_number }
    });

    const [rows] = await conn.query(`SELECT * FROM rma_cases WHERE id = ?`, [ins.insertId]);
    return rows[0];
  });
}

export async function resolveRmaCase(organizationId, userId, rmaId, payload) {
  const { resolution_type, evidence_note = '' } = payload;
  if (!['REPAIR', 'VENDOR_RETURN', 'WRITE_OFF'].includes(resolution_type)) {
    const err = new Error('resolution_type must be REPAIR, VENDOR_RETURN, or WRITE_OFF.');
    err.status = 400;
    throw err;
  }

  return withTransaction(async (conn) => {
    const [rows] = await conn.query(
      `SELECT * FROM rma_cases WHERE id = ? AND organization_id = ?`,
      [rmaId, organizationId]
    );
    if (!rows.length) {
      const err = new Error('RMA case not found.');
      err.status = 404;
      throw err;
    }
    const rma = rows[0];
    if (['REPAIRED_RESTOCKED', 'RETURNED_TO_VENDOR', 'WRITTEN_OFF'].includes(rma.status)) {
      const err = new Error(`RMA ${rma.rma_number} is already resolved (${rma.status}).`);
      err.status = 400;
      throw err;
    }

    const nextStatus =
      resolution_type === 'REPAIR'
        ? 'REPAIRED_RESTOCKED'
        : resolution_type === 'VENDOR_RETURN'
        ? 'RETURNED_TO_VENDOR'
        : 'WRITTEN_OFF';

    await conn.query(
      `UPDATE rma_cases SET resolution_type = ?, status = ?, evidence_note = COALESCE(NULLIF(?, ''), evidence_note),
       resolved_by = ?, resolved_at = NOW() WHERE id = ?`,
      [resolution_type, nextStatus, evidence_note, userId, rma.id]
    );

    await conn.query(
      `UPDATE products SET defective_stock = GREATEST(0, defective_stock - ?) WHERE id = ? AND organization_id = ?`,
      [rma.quantity, rma.product_id, organizationId]
    );

    if (resolution_type === 'REPAIR') {
      await conn.query(
        `UPDATE products SET stock_on_hand = stock_on_hand + ? WHERE id = ? AND organization_id = ?`,
        [rma.quantity, rma.product_id, organizationId]
      );
      await conn.query(
        `INSERT INTO stock_movements (
          organization_id, product_id, movement_type, quantity_delta, reference_code, reason, created_by
        ) VALUES (?, ?, 'RMA_RECOVERY', ?, ?, ?, ?)`,
        [organizationId, rma.product_id, rma.quantity, rma.rma_number, `Repaired & restocked from RMA ${rma.rma_number}`, userId]
      );
      if (rma.serial_id) {
        await conn.query(
          `UPDATE product_serials SET status = 'RECEIVED', location_zone = 'MAIN_WAREHOUSE' WHERE id = ?`,
          [rma.serial_id]
        );
      }
    } else if (resolution_type === 'WRITE_OFF') {
      await conn.query(
        `INSERT INTO stock_movements (
          organization_id, product_id, movement_type, quantity_delta, reference_code, reason, created_by
        ) VALUES (?, ?, 'RMA_WRITE_OFF', 0, ?, ?, ?)`,
        [organizationId, rma.product_id, rma.rma_number, `Written off via RMA ${rma.rma_number}`, userId]
      );
      if (rma.serial_id) {
        await conn.query(
          `UPDATE product_serials SET status = 'WRITTEN_OFF', location_zone = 'VENDOR_RMA' WHERE id = ?`,
          [rma.serial_id]
        );
      }
    } else if (rma.serial_id) {
      await conn.query(
        `UPDATE product_serials SET status = 'RETURNED', location_zone = 'VENDOR_RMA' WHERE id = ?`,
        [rma.serial_id]
      );
    }

    await syncProductAlerts(conn, organizationId, rma.product_id);
    await recordAudit(conn, {
      organizationId,
      userId,
      entityType: 'RMA',
      entityId: rma.id,
      action: 'RESOLVE_RMA',
      beforeValue: { status: rma.status },
      afterValue: { status: nextStatus, resolution_type }
    });

    const [updated] = await conn.query(`SELECT * FROM rma_cases WHERE id = ?`, [rma.id]);
    return updated[0];
  });
}

export async function getInventoryOverview(organizationId) {
  const [products] = await pool.query(
    `SELECT p.*,
            (p.stock_on_hand - p.reserved_stock) AS available_to_promise,
            COALESCE((
              SELECT SUM(di.quantity) FROM document_items di
              JOIN documents d ON d.id = di.document_id
              WHERE d.organization_id = p.organization_id AND d.doc_type = 'QUOTATION'
                AND d.status IN ('DRAFT','SENT') AND di.product_id = p.id
            ), 0) AS open_quote_demand,
            COALESCE((
              SELECT SUM(ABS(sm.quantity_delta)) FROM stock_movements sm
              WHERE sm.organization_id = p.organization_id AND sm.product_id = p.id
                AND sm.movement_type = 'HARD_DEDUCT'
                AND sm.created_at >= DATE_SUB(NOW(), INTERVAL 30 DAY)
            ), 0) AS velocity_30d
     FROM products p
     WHERE p.organization_id = ? AND p.is_active = 1
     ORDER BY (p.stock_on_hand - p.reserved_stock) <= p.min_stock_threshold DESC, p.name ASC`,
    [organizationId]
  );

  const [reservations] = await pool.query(
    `SELECT sr.*, t.tender_code, t.title AS tender_title, d.doc_number, d.status AS doc_status,
            p.sku, p.name AS product_name
     FROM stock_reservations sr
     JOIN tenders t ON t.id = sr.tender_id
     JOIN documents d ON d.id = sr.document_id
     JOIN products p ON p.id = sr.product_id
     WHERE sr.organization_id = ?
     ORDER BY sr.status = 'ACTIVE' DESC, sr.created_at DESC`,
    [organizationId]
  );

  const [alerts] = await pool.query(
    `SELECT sa.*, p.sku, p.name AS product_name, p.stock_on_hand, p.reserved_stock, p.max_stock_threshold
     FROM stock_alerts sa
     JOIN products p ON p.id = sa.product_id
     WHERE sa.organization_id = ? AND sa.status IN ('ACTIVE', 'ACKNOWLEDGED')
     ORDER BY sa.severity = 'CRITICAL' DESC, sa.created_at DESC`,
    [organizationId]
  );

  const [movements] = await pool.query(
    `SELECT sm.*, p.sku, p.name AS product_name, t.tender_code, d.doc_number, u.full_name AS created_by_name
     FROM stock_movements sm
     JOIN products p ON p.id = sm.product_id
     LEFT JOIN tenders t ON t.id = sm.tender_id
     LEFT JOIN documents d ON d.id = sm.document_id
     LEFT JOIN users u ON u.id = sm.created_by
     WHERE sm.organization_id = ?
     ORDER BY sm.created_at DESC, sm.id DESC
     LIMIT 50`,
    [organizationId]
  );

  const [reversals] = await pool.query(
    `SELECT sr.*, t.tender_code, d.doc_number, u.full_name AS created_by_name
     FROM stock_reversals sr
     JOIN tenders t ON t.id = sr.tender_id
     JOIN documents d ON d.id = sr.document_id
     LEFT JOIN users u ON u.id = sr.created_by
     WHERE sr.organization_id = ?
     ORDER BY sr.created_at DESC`,
    [organizationId]
  );

  const enrichedProducts = products.map((p) => {
    const atp = Number(p.available_to_promise);
    const openDemand = Number(p.open_quote_demand);
    const vel = Number(p.velocity_30d);
    const target = Math.max(Number(p.max_stock_threshold || 40), Number(p.min_stock_threshold) + openDemand + Math.ceil(vel * 0.5));
    const suggestedReorder = atp <= Number(p.min_stock_threshold) || atp < openDemand ? Math.max(0, Math.ceil(target - atp)) : 0;
    return {
      ...p,
      is_serialized: Boolean(p.is_serialized),
      available_to_promise: atp,
      open_quote_demand: openDemand,
      velocity_30d: vel,
      suggested_reorder_qty: suggestedReorder
    };
  });

  return {
    products: enrichedProducts,
    reservations,
    alerts,
    movements,
    reversals
  };
}
