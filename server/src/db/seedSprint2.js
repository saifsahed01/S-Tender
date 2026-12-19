import { fileURLToPath } from 'url';
import { pool, withTransaction } from '../config/db.js';
import { runMigrations } from './migrate.js';
import { nextSequenceNumber } from '../services/sequenceService.js';
import { syncProductAlerts } from '../services/inventoryService.js';

export async function seedSprint2Data() {
  await runMigrations();

  const [orgs] = await pool.query(`SELECT id FROM organizations LIMIT 1`);
  if (!orgs.length) return;
  const orgId = orgs[0].id;

  const [existingSerials] = await pool.query(
    `SELECT COUNT(*) AS cnt FROM product_serials WHERE organization_id = ?`,
    [orgId]
  );
  if (existingSerials[0].cnt > 0) {
    console.log('ℹ️ Sprint 2 inventory/serials already seeded.');
    return;
  }

  await withTransaction(async (conn) => {
    const [users] = await conn.query(`SELECT id FROM users WHERE organization_id = ? LIMIT 1`, [orgId]);
    const userId = users[0]?.id || null;

    const [products] = await conn.query(`SELECT * FROM products WHERE organization_id = ?`, [orgId]);
    const prodBySku = new Map(products.map((p) => [p.sku, p]));

    // Opening stock movements for all products
    for (const p of products) {
      if (p.stock_on_hand > 0) {
        await conn.query(
          `INSERT INTO stock_movements (
            organization_id, product_id, movement_type, quantity_delta, unit_cost,
            reference_code, reason, created_by
          ) VALUES (?, ?, 'OPENING_STOCK', ?, ?, 'INIT-2026', 'Initial Sprint 2 stock baseline', ?)`,
          [orgId, p.id, p.stock_on_hand, p.cost_price, userId]
        );
      }
    }

    // Seed unique serial numbers for serialized products
    const serialSeeds = [
      ['NET-SW-48P', 'FOC2841X90A', 'DISPATCHED', 'CLIENT_SITE'],
      ['NET-SW-48P', 'FOC2841X90B', 'DISPATCHED', 'CLIENT_SITE'],
      ['NET-SW-48P', 'FOC2841X90C', 'RECEIVED', 'MAIN_WAREHOUSE'],
      ['NET-SW-48P', 'FOC2841X90D', 'RECEIVED', 'MAIN_WAREHOUSE'],
      ['NET-FW-200F', 'FG200FTK26009112', 'DISPATCHED', 'CLIENT_SITE'],
      ['NET-FW-200F', 'FG200FTK26009113', 'RECEIVED', 'MAIN_WAREHOUSE'],
      ['NET-AP-6E', 'AR635-001', 'RECEIVED', 'MAIN_WAREHOUSE'],
      ['NET-AP-6E', 'AR635-002', 'RECEIVED', 'MAIN_WAREHOUSE'],
      ['NET-AP-6E', 'AR635-003', 'RECEIVED', 'MAIN_WAREHOUSE'],
      ['NET-AP-6E', 'AR635-004', 'RECEIVED', 'MAIN_WAREHOUSE'],
      ['PWR-UPS-10K', 'AS2604100881', 'DISPATCHED', 'CLIENT_SITE'],
      ['PWR-UPS-10K', 'AS2604100882', 'DISPATCHED', 'CLIENT_SITE'],
      ['PWR-UPS-10K', 'AS2604100883', 'RECEIVED', 'MAIN_WAREHOUSE'],
      ['SRV-DL-R750', 'DL750XS-88201', 'RECEIVED', 'MAIN_WAREHOUSE'],
      ['SRV-DL-R750', 'DL750XS-88202', 'DEFECTIVE', 'DEFECTIVE_QUARANTINE']
    ];

    let rmaSerialId = null;
    for (const [sku, sn, st, zone] of serialSeeds) {
      const p = prodBySku.get(sku);
      if (!p) continue;
      const [ins] = await conn.query(
        `INSERT INTO product_serials (
          organization_id, product_id, serial_number, barcode_value, status, location_zone, batch_ref, notes
        ) VALUES (?, ?, ?, ?, ?, ?, 'BATCH-2026-01', 'Seeded warehouse inventory unit')`,
        [orgId, p.id, sn, sn, st, zone]
      );
      await conn.query(
        `INSERT INTO serial_events (
          serial_id, organization_id, from_status, to_status, from_zone, to_zone, notes, scanned_by
        ) VALUES (?, ?, NULL, ?, NULL, ?, 'Initial Sprint 2 serial registration', ?)`,
        [ins.insertId, orgId, st, zone, userId]
      );
      if (st === 'DEFECTIVE') rmaSerialId = ins.insertId;
    }

    // Seed 1 quarantined RMA case for SRV-DL-R750 (excluded from available stock)
    const srv = prodBySku.get('SRV-DL-R750');
    if (srv) {
      const rmaNo = await nextSequenceNumber(conn, orgId, 'RMA');
      await conn.query(
        `UPDATE products SET stock_on_hand = GREATEST(0, stock_on_hand - 1), defective_stock = defective_stock + 1, min_stock_threshold = 4 WHERE id = ?`,
        [srv.id]
      );
      await conn.query(
        `INSERT INTO rma_cases (
          organization_id, rma_number, product_id, serial_id, serial_number,
          quantity, reason_code, status, vendor_name, evidence_note, created_by
        ) VALUES (?, ?, ?, ?, 'DL750XS-88202', 1, 'DOA', 'QUARANTINED', 'Dell Enterprise Distribution BD', 'PSU rail failed POST during pre-dispatch burn-in', ?)`,
        [orgId, rmaNo, srv.id, rmaSerialId, userId]
      );
      await conn.query(
        `INSERT INTO stock_movements (
          organization_id, product_id, movement_type, quantity_delta, reference_code, reason, created_by
        ) VALUES (?, ?, 'DEFECTIVE_ISOLATE', -1, ?, 'DOA unit isolated to quarantine', ?)`,
        [orgId, srv.id, rmaNo, userId]
      );
    }

    // Seed 1 active soft reservation on the approved quotation if present
    const [approvedQuotes] = await conn.query(
      `SELECT d.id, d.tender_id, d.doc_number, d.valid_until FROM documents d
       WHERE d.organization_id = ? AND d.doc_type = 'QUOTATION' AND d.status = 'APPROVED' LIMIT 1`,
      [orgId]
    );
    if (approvedQuotes.length) {
      const q = approvedQuotes[0];
      const [qItems] = await conn.query(`SELECT * FROM document_items WHERE document_id = ?`, [q.id]);
      for (const qi of qItems.slice(0, 1)) {
        if (!qi.product_id) continue;
        await conn.query(
          `INSERT INTO stock_reservations (
            organization_id, tender_id, document_id, product_id, quantity,
            reservation_type, status, expires_at, notes, created_by
          ) VALUES (?, ?, ?, ?, ?, 'SOFT_RESERVE', 'ACTIVE', ?, ?, ?)`,
          [orgId, q.tender_id, q.id, qi.product_id, qi.quantity, q.valid_until, `Soft-reserve for ${q.doc_number}`, userId]
        );
        await conn.query(
          `UPDATE products SET reserved_stock = reserved_stock + ? WHERE id = ?`,
          [qi.quantity, qi.product_id]
        );
      }
    }

    // Sync threshold alerts across all products
    for (const p of products) {
      await syncProductAlerts(conn, orgId, p.id);
    }
  });

  console.log('✅ Seeded Sprint 2 serials, stock movements, RMA quarantine, and threshold alerts.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  seedSprint2Data()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('❌ Sprint 2 seed failed:', err);
      process.exit(1);
    });
}
