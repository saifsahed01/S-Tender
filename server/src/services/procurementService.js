import { pool, withTransaction } from '../config/db.js';
import { nextSequenceNumber } from './sequenceService.js';
import { recordAudit } from './auditService.js';
import { syncProductAlerts } from './inventoryService.js';

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export const PO_TRANSITIONS = Object.freeze({
  PENDING: ['ORDERED', 'CLOSED'],
  ORDERED: ['PARTIALLY_RECEIVED', 'RECEIVED', 'CLOSED'],
  PARTIALLY_RECEIVED: ['RECEIVED', 'CLOSED'],
  RECEIVED: ['CLOSED'],
  CLOSED: []
});

/**
 * Pure Landed Cost & Weighted Average Cost (WAC) calculation engine.
 */
export function calculateLandedAndWac(items = [], overhead = {}, allocationMethod = 'BY_VALUE') {
  const freight = Math.max(0, Number(overhead.freight_cost || 0));
  const customs = Math.max(0, Number(overhead.customs_cost || 0));
  const insurance = Math.max(0, Number(overhead.insurance_cost || 0));
  const handling = Math.max(0, Number(overhead.handling_cost || 0));
  const totalOverhead = round2(freight + customs + insurance + handling);

  const totalBaseValue = items.reduce(
    (s, it) => s + Math.max(0, Number(it.received_qty || 0)) * Math.max(0, Number(it.unit_cost || 0)),
    0
  );
  const totalQty = items.reduce((s, it) => s + Math.max(0, Number(it.received_qty || 0)), 0);

  let allocatedSoFar = 0;
  const computed = items.map((it, idx) => {
    const qty = Math.max(0, Number(it.received_qty || 0));
    const unitCost = Math.max(0, Number(it.unit_cost || 0));
    const baseLineCost = round2(qty * unitCost);

    let allocatedOverhead = 0;
    if (totalOverhead > 0 && qty > 0) {
      if (idx === items.length - 1) {
        allocatedOverhead = round2(Math.max(0, totalOverhead - allocatedSoFar));
      } else if (allocationMethod === 'BY_QTY' && totalQty > 0) {
        allocatedOverhead = round2((totalOverhead * qty) / totalQty);
      } else if (totalBaseValue > 0) {
        allocatedOverhead = round2((totalOverhead * baseLineCost) / totalBaseValue);
      }
      allocatedSoFar = round2(allocatedSoFar + allocatedOverhead);
    }

    const landedLineTotal = round2(baseLineCost + allocatedOverhead);
    const landedUnitCost = qty > 0 ? round2(landedLineTotal / qty) : unitCost;

    const existingStock = Math.max(0, Number(it.existing_stock || 0));
    const existingWac = Math.max(0, Number(it.existing_wac || 0));
    const newWac =
      existingStock + qty > 0
        ? round2((existingStock * existingWac + qty * landedUnitCost) / (existingStock + qty))
        : landedUnitCost;

    return {
      ...it,
      received_qty: qty,
      unit_cost: unitCost,
      base_line_cost: baseLineCost,
      allocated_landed_cost: allocatedOverhead,
      landed_line_total: landedLineTotal,
      landed_unit_cost: landedUnitCost,
      new_wac: newWac
    };
  });

  return {
    items: computed,
    total_overhead: totalOverhead,
    total_goods_cost: round2(totalBaseValue),
    total_landed_cost: round2(totalBaseValue + totalOverhead)
  };
}

/**
 * 3.1 Automated Deficit Detection Engine:
 * Evaluates physical stock + reserved + in-transit PO qty vs. open quotation demand per SKU per project.
 */
export async function detectDeficits(organizationId, tenderIdFilter = null) {
  const [products] = await pool.query(
    `SELECT id, sku, name, category, unit, stock_on_hand, reserved_stock, wac_cost, cost_price, base_price
     FROM products WHERE organization_id = ? AND is_active = 1`,
    [organizationId]
  );
  const prodMap = new Map(products.map((p) => [p.id, p]));

  // In-transit qty from open POs
  const [inTransitRows] = await pool.query(
    `SELECT pi.product_id, COALESCE(SUM(GREATEST(0, pi.requested_qty - pi.received_qty)), 0) AS in_transit_qty
     FROM procurement_items pi
     JOIN procurement_lists pl ON pl.id = pi.procurement_id
     WHERE pl.organization_id = ? AND pl.status IN ('PENDING', 'ORDERED', 'PARTIALLY_RECEIVED')
     GROUP BY pi.product_id`,
    [organizationId]
  );
  const inTransitByProd = new Map(inTransitRows.map((r) => [r.product_id, Number(r.in_transit_qty)]));

  // Open quotation demand (DRAFT / SENT / APPROVED quotes not yet converted to a Finalized Bill)
  let demandSql = `
    SELECT d.tender_id, t.tender_code, t.title AS tender_title, c.name AS client_name,
           d.id AS document_id, d.doc_number, d.status AS doc_status,
           di.product_id, di.sku, di.product_name, SUM(di.quantity) AS demanded_qty
    FROM document_items di
    JOIN documents d ON d.id = di.document_id
    JOIN tenders t ON t.id = d.tender_id
    JOIN clients c ON c.id = t.client_id
    WHERE d.organization_id = ?
      AND d.doc_type = 'QUOTATION'
      AND d.status IN ('DRAFT', 'SENT', 'APPROVED')
      AND di.product_id IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM documents b
        WHERE b.source_document_id = d.id AND b.doc_type = 'BILL' AND b.status = 'FINALIZED'
      )
  `;
  const params = [organizationId];
  if (tenderIdFilter) {
    demandSql += ` AND d.tender_id = ?`;
    params.push(tenderIdFilter);
  }
  demandSql += ` GROUP BY d.tender_id, t.tender_code, t.title, c.name, d.id, d.doc_number, d.status, di.product_id, di.sku, di.product_name
                 ORDER BY t.id DESC, di.sku ASC`;

  const [demandRows] = await pool.query(demandSql, params);

  const projectDeficits = [];
  const aggregateBySku = new Map();

  for (const row of demandRows) {
    const p = prodMap.get(row.product_id);
    if (!p) continue;

    const physical = Number(p.stock_on_hand || 0);
    const reserved = Number(p.reserved_stock || 0);
    const inTransit = inTransitByProd.get(p.id) || 0;
    const demanded = Number(row.demanded_qty || 0);

    // If this quote is APPROVED, its own demand is already inside `reserved`; otherwise compare against ATP + inTransit
    const effectiveSupply =
      row.doc_status === 'APPROVED'
        ? Math.max(0, physical) + inTransit
        : Math.max(0, physical - reserved) + inTransit;

    const shortage = Math.max(0, round2(demanded - effectiveSupply));

    projectDeficits.push({
      tender_id: row.tender_id,
      tender_code: row.tender_code,
      tender_title: row.tender_title,
      client_name: row.client_name,
      document_id: row.document_id,
      doc_number: row.doc_number,
      doc_status: row.doc_status,
      product_id: p.id,
      sku: p.sku,
      product_name: p.name,
      unit: p.unit,
      physical_stock: physical,
      reserved_stock: reserved,
      in_transit_qty: inTransit,
      demanded_qty: demanded,
      shortage_qty: shortage,
      estimated_unit_cost: Number(p.wac_cost || p.cost_price || p.base_price * 0.75)
    });

    if (!aggregateBySku.has(p.id)) {
      aggregateBySku.set(p.id, {
        product_id: p.id,
        sku: p.sku,
        product_name: p.name,
        unit: p.unit,
        physical_stock: physical,
        reserved_stock: reserved,
        in_transit_qty: inTransit,
        total_open_demand: 0,
        net_shortage_qty: 0,
        estimated_unit_cost: Number(p.wac_cost || p.cost_price || 0)
      });
    }
    const agg = aggregateBySku.get(p.id);
    agg.total_open_demand = round2(agg.total_open_demand + demanded);
    agg.net_shortage_qty = Math.max(0, round2(agg.total_open_demand - (physical + inTransit)));
  }

  return {
    project_deficits: projectDeficits,
    shortages_only: projectDeficits.filter((d) => d.shortage_qty > 0),
    aggregate_by_sku: Array.from(aggregateBySku.values())
  };
}

export async function listProcurementLists(organizationId) {
  const [lists] = await pool.query(
    `SELECT pl.*, t.tender_code, t.title AS tender_title, v.name AS vendor_name, v.vendor_code,
            (SELECT COUNT(*) FROM procurement_items pi WHERE pi.procurement_id = pl.id) AS item_count
     FROM procurement_lists pl
     LEFT JOIN tenders t ON t.id = pl.tender_id
     LEFT JOIN vendors v ON v.id = pl.vendor_id
     WHERE pl.organization_id = ?
     ORDER BY pl.created_at DESC, pl.id DESC`,
    [organizationId]
  );

  const [items] = await pool.query(
    `SELECT pi.* FROM procurement_items pi
     JOIN procurement_lists pl ON pl.id = pi.procurement_id
     WHERE pl.organization_id = ?
     ORDER BY pi.id ASC`,
    [organizationId]
  );

  const byPo = new Map();
  for (const it of items) {
    if (!byPo.has(it.procurement_id)) byPo.set(it.procurement_id, []);
    byPo.get(it.procurement_id).push(it);
  }

  return lists.map((l) => ({
    ...l,
    items: byPo.get(l.id) || [],
    allowed_next_states: PO_TRANSITIONS[l.status] || []
  }));
}

export async function createProcurementList(organizationId, userId, payload) {
  const { tender_id = null, vendor_id = null, expected_date = null, notes = '', items = [] } = payload;
  if (!Array.isArray(items) || items.length === 0) {
    const err = new Error('At least one procurement item is required.');
    err.status = 400;
    throw err;
  }

  const poId = await withTransaction(async (conn) => {
    const poNumber = await nextSequenceNumber(conn, organizationId, 'PO');
    let subtotal = 0;

    const prepared = [];
    for (const it of items) {
      const [pRows] = await conn.query(
        `SELECT id, sku, name, wac_cost, cost_price FROM products WHERE id = ? AND organization_id = ?`,
        [it.product_id, organizationId]
      );
      if (!pRows.length) continue;
      const p = pRows[0];
      const reqQty = Math.max(0.01, Number(it.requested_qty || it.quantity || 1));
      const unitCost = Math.max(0, Number(it.unit_cost ?? p.wac_cost ?? p.cost_price ?? 0));
      const lineTotal = round2(reqQty * unitCost);
      subtotal = round2(subtotal + lineTotal);
      prepared.push({
        product_id: p.id,
        sku: p.sku,
        product_name: p.name,
        requested_qty: reqQty,
        unit_cost: unitCost,
        line_total: lineTotal
      });
    }

    if (!prepared.length) {
      const err = new Error('No valid products found for procurement list.');
      err.status = 400;
      throw err;
    }

    const [ins] = await conn.query(
      `INSERT INTO procurement_lists (
        organization_id, po_number, tender_id, vendor_id, status, expected_date,
        subtotal, landed_total, notes, created_by
      ) VALUES (?, ?, ?, ?, 'PENDING', ?, ?, ?, ?, ?)`,
      [organizationId, poNumber, tender_id || null, vendor_id || null, expected_date || null, subtotal, subtotal, notes, userId]
    );

    const newPoId = ins.insertId;
    for (const item of prepared) {
      await conn.query(
        `INSERT INTO procurement_items (
          procurement_id, product_id, sku, product_name, requested_qty, received_qty,
          unit_cost, allocated_landed_cost, landed_unit_cost, line_total
        ) VALUES (?, ?, ?, ?, ?, 0, ?, 0, ?, ?)`,
        [newPoId, item.product_id, item.sku, item.product_name, item.requested_qty, item.unit_cost, item.unit_cost, item.line_total]
      );
    }

    await recordAudit(conn, {
      organizationId,
      userId,
      entityType: 'PROCUREMENT',
      entityId: newPoId,
      action: 'CREATE_PO',
      afterValue: { po_number: poNumber, tender_id, vendor_id, subtotal, items: prepared }
    });

    return newPoId;
  });

  const all = await listProcurementLists(organizationId);
  return all.find((x) => x.id === poId);
}

export async function generateProcurementFromDeficit(organizationId, userId, { tender_id, vendor_id = null }) {
  const deficits = await detectDeficits(organizationId, tender_id || null);
  const items = deficits.shortages_only.map((d) => ({
    product_id: d.product_id,
    requested_qty: d.shortage_qty,
    unit_cost: d.estimated_unit_cost
  }));

  if (!items.length) {
    const err = new Error('No material deficits detected for this selection.');
    err.status = 400;
    throw err;
  }

  return createProcurementList(organizationId, userId, {
    tender_id: tender_id || null,
    vendor_id,
    notes: tender_id
      ? `Auto-generated from Deficit Detection Engine for Tender #${tender_id}`
      : 'Auto-generated from aggregate Deficit Detection Engine',
    items
  });
}

export async function transitionProcurementState(organizationId, userId, poId, nextStatus) {
  const [rows] = await pool.query(
    `SELECT * FROM procurement_lists WHERE id = ? AND organization_id = ?`,
    [poId, organizationId]
  );
  if (!rows.length) {
    const err = new Error('Procurement list not found.');
    err.status = 404;
    throw err;
  }
  const cur = rows[0];
  const allowed = PO_TRANSITIONS[cur.status] || [];
  if (!allowed.includes(nextStatus)) {
    const err = new Error(`Invalid PO state transition ${cur.status} -> ${nextStatus}.`);
    err.status = 400;
    throw err;
  }
  await pool.query(`UPDATE procurement_lists SET status = ? WHERE id = ?`, [nextStatus, poId]);
  await recordAudit(pool, {
    organizationId,
    userId,
    entityType: 'PROCUREMENT',
    entityId: poId,
    action: 'PO_STATE_TRANSITION',
    beforeValue: { status: cur.status },
    afterValue: { status: nextStatus }
  });
  const all = await listProcurementLists(organizationId);
  return all.find((x) => x.id === poId);
}

/**
 * 3.2 + 3.4 Goods Receipt Note (GRN):
 * Allocates landed costs, recalculates WAC per SKU, syncs to inventory & serials,
 * updates PO lifecycle, and posts Vendor Payable invoice entry.
 */
export async function receiveProcurementGrn(organizationId, userId, poId, payload) {
  const {
    vendor_id = null,
    invoice_number = '',
    invoice_date = null,
    due_date = null,
    allocation_method = 'BY_VALUE',
    freight_cost = 0,
    customs_cost = 0,
    insurance_cost = 0,
    handling_cost = 0,
    items = []
  } = payload;

  if (!Array.isArray(items) || items.length === 0) {
    const err = new Error('At least one GRN received item is required.');
    err.status = 400;
    throw err;
  }

  return withTransaction(async (conn) => {
    const [poRows] = await conn.query(
      `SELECT * FROM procurement_lists WHERE id = ? AND organization_id = ?`,
      [poId, organizationId]
    );
    if (!poRows.length) {
      const err = new Error('Procurement list not found.');
      err.status = 404;
      throw err;
    }
    const po = poRows[0];
    if (po.status === 'CLOSED') {
      const err = new Error('Cannot receive goods on a CLOSED procurement list.');
      err.status = 400;
      throw err;
    }

    const [poItems] = await conn.query(
      `SELECT * FROM procurement_items WHERE procurement_id = ?`,
      [poId]
    );
    const poItemMap = new Map(poItems.map((i) => [i.product_id, i]));

    const enrichedInput = [];
    for (const rcv of items) {
      const qty = Math.max(0, Number(rcv.received_qty || 0));
      if (qty <= 0) continue;
      const [pRows] = await conn.query(
        `SELECT id, sku, name, stock_on_hand, wac_cost, cost_price FROM products WHERE id = ? AND organization_id = ?`,
        [rcv.product_id, organizationId]
      );
      if (!pRows.length) continue;
      const prod = pRows[0];
      const poItem = poItemMap.get(prod.id);
      enrichedInput.push({
        product_id: prod.id,
        sku: prod.sku,
        product_name: prod.name,
        received_qty: qty,
        unit_cost: Number(rcv.unit_cost ?? poItem?.unit_cost ?? prod.wac_cost ?? prod.cost_price ?? 0),
        existing_stock: Number(prod.stock_on_hand || 0),
        existing_wac: Number(prod.wac_cost || prod.cost_price || 0),
        serial_numbers: Array.isArray(rcv.serial_numbers)
          ? rcv.serial_numbers.map((s) => String(s).trim()).filter(Boolean)
          : []
      });
    }

    if (!enrichedInput.length) {
      const err = new Error('No positive received quantities provided.');
      err.status = 400;
      throw err;
    }

    const calc = calculateLandedAndWac(
      enrichedInput,
      { freight_cost, customs_cost, insurance_cost, handling_cost },
      allocation_method
    );

    const grnNumber = await nextSequenceNumber(conn, organizationId, 'GRN');
    const resolvedVendorId = vendor_id || po.vendor_id || null;
    const today = new Date().toISOString().slice(0, 10);

    // Sync each item to inventory, WAC, serials, and procurement_items
    for (const item of calc.items) {
      await conn.query(
        `UPDATE products
         SET stock_on_hand = stock_on_hand + ?, wac_cost = ?, cost_price = ?
         WHERE id = ? AND organization_id = ?`,
        [item.received_qty, item.new_wac, item.new_wac, item.product_id, organizationId]
      );

      await conn.query(
        `INSERT INTO stock_movements (
          organization_id, product_id, tender_id, movement_type, quantity_delta,
          unit_cost, reference_code, reason, created_by
        ) VALUES (?, ?, ?, 'STOCK_IN', ?, ?, ?, ?, ?)`,
        [
          organizationId,
          item.product_id,
          po.tender_id,
          item.received_qty,
          item.landed_unit_cost,
          grnNumber,
          `GRN ${grnNumber} (${po.po_number}) · Landed Unit Cost ${item.landed_unit_cost} → New WAC ${item.new_wac}`,
          userId
        ]
      );

      if (poItemMap.has(item.product_id)) {
        await conn.query(
          `UPDATE procurement_items
           SET received_qty = received_qty + ?,
               allocated_landed_cost = allocated_landed_cost + ?,
               landed_unit_cost = ?
           WHERE procurement_id = ? AND product_id = ?`,
          [item.received_qty, item.allocated_landed_cost, item.landed_unit_cost, poId, item.product_id]
        );
      }

      for (const sn of item.serial_numbers || []) {
        const [ins] = await conn.query(
          `INSERT INTO product_serials (
            organization_id, product_id, serial_number, barcode_value, status,
            location_zone, batch_ref, notes
          ) VALUES (?, ?, ?, ?, 'RECEIVED', 'MAIN_WAREHOUSE', ?, ?)`,
          [organizationId, item.product_id, sn, sn, grnNumber, `Received via ${grnNumber}`]
        );
        await conn.query(
          `INSERT INTO serial_events (
            serial_id, organization_id, from_status, to_status, from_zone, to_zone, notes, scanned_by
          ) VALUES (?, ?, NULL, 'RECEIVED', NULL, 'MAIN_WAREHOUSE', ?, ?)`,
          [ins.insertId, organizationId, `GRN ${grnNumber} receipt`, userId]
        );
      }

      await syncProductAlerts(conn, organizationId, item.product_id);
    }

    // Update PO status & landed totals
    const [updatedPoItems] = await conn.query(
      `SELECT requested_qty, received_qty FROM procurement_items WHERE procurement_id = ?`,
      [poId]
    );
    const allReceived = updatedPoItems.every((i) => Number(i.received_qty) >= Number(i.requested_qty));
    const nextPoStatus = allReceived ? 'RECEIVED' : 'PARTIALLY_RECEIVED';

    await conn.query(
      `UPDATE procurement_lists
       SET status = ?, vendor_id = COALESCE(?, vendor_id),
           allocation_method = ?,
           freight_cost = freight_cost + ?,
           customs_cost = customs_cost + ?,
           insurance_cost = insurance_cost + ?,
           handling_cost = handling_cost + ?,
           landed_total = subtotal + freight_cost + customs_cost + insurance_cost + handling_cost
       WHERE id = ?`,
      [
        nextPoStatus,
        resolvedVendorId,
        allocation_method,
        Number(freight_cost || 0),
        Number(customs_cost || 0),
        Number(insurance_cost || 0),
        Number(handling_cost || 0),
        poId
      ]
    );

    const [grnIns] = await conn.query(
      `INSERT INTO goods_receipts (
        organization_id, grn_number, procurement_id, vendor_id, invoice_number,
        invoice_date, due_date, freight_cost, customs_cost, insurance_cost, handling_cost,
        total_goods_cost, total_landed_cost, items_json, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        organizationId,
        grnNumber,
        poId,
        resolvedVendorId,
        invoice_number || grnNumber,
        invoice_date || today,
        due_date || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
        Number(freight_cost || 0),
        Number(customs_cost || 0),
        Number(insurance_cost || 0),
        Number(handling_cost || 0),
        calc.total_goods_cost,
        calc.total_landed_cost,
        JSON.stringify(calc.items),
        userId
      ]
    );

    // Post Purchase Invoice to Vendor Ledger automatically when vendor_id is present
    if (resolvedVendorId) {
      const [vRows] = await conn.query(`SELECT tds_rate FROM vendors WHERE id = ?`, [resolvedVendorId]);
      const tdsRate = Number(vRows[0]?.tds_rate || 0);
      const tdsAmt = tdsRate > 0 ? round2((calc.total_goods_cost * tdsRate) / 100) : 0;

      await conn.query(
        `INSERT INTO vendor_ledger_entries (
          organization_id, vendor_id, entry_date, due_date, entry_type, reference_no,
          procurement_id, debit_amount, credit_amount, tds_amount, notes, created_by
        ) VALUES (?, ?, ?, ?, 'PURCHASE_INVOICE', ?, ?, 0, ?, ?, ?, ?)`,
        [
          organizationId,
          resolvedVendorId,
          invoice_date || today,
          due_date || new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
          invoice_number || grnNumber,
          poId,
          calc.total_goods_cost,
          tdsAmt,
          `GRN ${grnNumber} (${po.po_number}) goods payable`,
          userId
        ]
      );

      if (tdsAmt > 0) {
        await conn.query(
          `INSERT INTO vendor_ledger_entries (
            organization_id, vendor_id, entry_date, entry_type, reference_no,
            procurement_id, debit_amount, credit_amount, tds_amount, notes, created_by
          ) VALUES (?, ?, ?, 'TDS_DEDUCTION', ?, ?, ?, 0, ?, ?, ?)`,
          [
            organizationId,
            resolvedVendorId,
            invoice_date || today,
            `TDS-${grnNumber}`,
            poId,
            tdsAmt,
            tdsAmt,
            `Auto TDS (${tdsRate}%) on ${invoice_number || grnNumber}`,
            userId
          ]
        );
      }
    }

    await recordAudit(conn, {
      organizationId,
      userId,
      entityType: 'GRN',
      entityId: grnIns.insertId,
      action: 'RECEIVE_GRN_AND_WAC',
      afterValue: {
        grn_number: grnNumber,
        po_number: po.po_number,
        total_landed_cost: calc.total_landed_cost,
        items: calc.items.map((i) => ({ sku: i.sku, qty: i.received_qty, landed_unit: i.landed_unit_cost, new_wac: i.new_wac }))
      }
    });

    const [grnRows] = await conn.query(`SELECT * FROM goods_receipts WHERE id = ?`, [grnIns.insertId]);
    return grnRows[0];
  });
}

export async function exportProcurementCsv(organizationId, poId) {
  const lists = await listProcurementLists(organizationId);
  const po = lists.find((x) => x.id === Number(poId));
  if (!po) {
    const err = new Error('Procurement list not found.');
    err.status = 404;
    throw err;
  }

  const lines = [
    ['PO Number', 'Tender Code', 'Vendor', 'Status', 'SKU', 'Product Name', 'Requested Qty', 'Received Qty', 'Unit Cost', 'Line Total'].join(',')
  ];
  for (const it of po.items) {
    lines.push(
      [
        po.po_number,
        po.tender_code || 'GENERAL',
        `"${(po.vendor_name || 'Unassigned').replace(/"/g, '""')}"`,
        po.status,
        it.sku,
        `"${it.product_name.replace(/"/g, '""')}"`,
        it.requested_qty,
        it.received_qty,
        it.unit_cost,
        it.line_total
      ].join(',')
    );
  }
  return { po, csv: lines.join('\n') };
}
