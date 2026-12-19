import { fileURLToPath } from 'url';
import { pool, withTransaction } from '../config/db.js';
import { runMigrations } from './migrate.js';
import { createVendor, postVendorLedgerEntry, recordArReceipt } from '../services/financeService.js';
import {
  createProcurementList,
  receiveProcurementGrn,
  transitionProcurementState
} from '../services/procurementService.js';

export async function seedSprint3Data() {
  await runMigrations();

  const [orgs] = await pool.query(`SELECT id FROM organizations LIMIT 1`);
  if (!orgs.length) return;
  const orgId = orgs[0].id;

  const [existingVendors] = await pool.query(
    `SELECT COUNT(*) AS cnt FROM vendors WHERE organization_id = ? AND name = 'Global NetDist & Enterprise Supply'`,
    [orgId]
  );
  if (existingVendors[0].cnt > 0) {
    console.log('ℹ️ Sprint 3 procurement & finance data already seeded.');
    return;
  }

  const [users] = await pool.query(`SELECT id FROM users WHERE organization_id = ? LIMIT 1`, [orgId]);
  const userId = users[0]?.id || null;

  // Update HSN/SAC codes on seeded products
  await pool.query(`UPDATE products SET hsn_sac_code = '8517' WHERE category = 'Networking' AND organization_id = ?`, [orgId]);
  await pool.query(`UPDATE products SET hsn_sac_code = '8504' WHERE category = 'Power & Backup' AND organization_id = ?`, [orgId]);
  await pool.query(`UPDATE products SET hsn_sac_code = '8471' WHERE category = 'Compute & Storage' AND organization_id = ?`, [orgId]);
  await pool.query(`UPDATE products SET hsn_sac_code = '8544' WHERE category = 'Cabling & Passive' AND organization_id = ?`, [orgId]);
  await pool.query(`UPDATE products SET hsn_sac_code = '9987' WHERE category = 'Services' AND organization_id = ?`, [orgId]);

  // 1. Vendors
  const v1 = await createVendor(orgId, userId, {
    name: 'Global NetDist & Enterprise Supply',
    tax_id: 'BIN-11223344-0101',
    email: 'orders@netdist.io',
    phone: '+880 1711-889900',
    address: 'Banani Commercial Area, Dhaka 1213',
    payment_terms: 'Net 30',
    opening_balance: 185000,
    tds_rate: 2
  });

  const v2 = await createVendor(orgId, userId, {
    name: 'Schneider & APC Power Solutions BD',
    tax_id: 'BIN-55667788-0202',
    email: 'channel@apcpower.com.bd',
    phone: '+880 1811-223344',
    address: 'Tejgaon Industrial Area, Dhaka 1208',
    payment_terms: 'Net 45',
    opening_balance: 0,
    tds_rate: 3
  });

  await postVendorLedgerEntry(orgId, userId, v1.id, {
    entry_type: 'PAYMENT',
    amount: 100000,
    reference_no: 'EFT-VND-0091',
    notes: 'Partial settlement against opening balance'
  });

  await postVendorLedgerEntry(orgId, userId, v2.id, {
    entry_type: 'ADVANCE',
    amount: 75000,
    reference_no: 'ADV-APC-2026',
    notes: 'Advance deposit for Q4 UPS allocation'
  });

  // 2. Procurement Lists + 1 Received GRN with Landed Cost & WAC
  const [products] = await pool.query(`SELECT * FROM products WHERE organization_id = ? ORDER BY id ASC`, [orgId]);
  const [tenders] = await pool.query(`SELECT id FROM tenders WHERE organization_id = ? ORDER BY id ASC`, [orgId]);

  if (products.length >= 5) {
    const po1 = await createProcurementList(orgId, userId, {
      tender_id: tenders[0]?.id || null,
      vendor_id: v1.id,
      expected_date: '2026-12-20',
      notes: 'Q4 Core Networking restock shipment',
      items: [
        { product_id: products[0].id, requested_qty: 3, unit_cost: 192000 },
        { product_id: products[1].id, requested_qty: 2, unit_cost: 340000 }
      ]
    });
    await transitionProcurementState(orgId, userId, po1.id, 'ORDERED');
    await receiveProcurementGrn(orgId, userId, po1.id, {
      vendor_id: v1.id,
      invoice_number: 'INV-ND-9042',
      allocation_method: 'BY_VALUE',
      freight_cost: 18000,
      customs_cost: 24000,
      insurance_cost: 4500,
      handling_cost: 3500,
      items: [
        { product_id: products[0].id, received_qty: 3, unit_cost: 192000 },
        { product_id: products[1].id, received_qty: 2, unit_cost: 340000 }
      ]
    });

    // PO2 stays in ORDERED (in-transit)
    const po2 = await createProcurementList(orgId, userId, {
      tender_id: tenders[1]?.id || null,
      vendor_id: v2.id,
      expected_date: '2026-12-26',
      notes: 'In-transit UPS & Server batch',
      items: [{ product_id: products[3].id, requested_qty: 4, unit_cost: 258000 }]
    });
    await transitionProcurementState(orgId, userId, po2.id, 'ORDERED');
  }

  // 3. AR Receipts (1 cleared Bank Transfer + 1 Pending PDC Cheque)
  const [bills] = await pool.query(
    `SELECT d.id, d.grand_total, t.client_id FROM documents d
     JOIN tenders t ON t.id = d.tender_id
     WHERE d.organization_id = ? AND d.doc_type = 'BILL' AND d.status = 'FINALIZED'
     ORDER BY d.id ASC`,
    [orgId]
  );

  if (bills.length > 0) {
    const b1 = bills[0];
    const partAmt = Math.round(Number(b1.grand_total) * 0.5);
    await recordArReceipt(orgId, userId, {
      client_id: b1.client_id,
      payment_method: 'BANK_TRANSFER',
      amount: partAmt,
      tds_deducted: Math.round(partAmt * 0.02),
      reference_no: 'RTGS-MB-8812',
      notes: '50% advance milestone collection',
      allocations: [{ document_id: b1.id, allocated_amount: partAmt }]
    });

    const remAmt = Math.max(1000, Math.round(Number(b1.grand_total) - partAmt));
    await recordArReceipt(orgId, userId, {
      client_id: b1.client_id,
      payment_method: 'CHEQUE_PDC',
      amount: remAmt,
      pdc_cheque_no: 'CHQ-449012',
      pdc_bank_name: 'Standard Chartered BD',
      pdc_date: '2026-12-30',
      notes: 'Post-dated cheque for remaining balance',
      allocations: [{ document_id: b1.id, allocated_amount: remAmt }]
    });
  }

  console.log('✅ Seeded Sprint 3 vendors, POs, GRN/WAC, vendor ledger, AR receipts, and PDCs.');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  seedSprint3Data()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('❌ Sprint 3 seed failed:', err);
      process.exit(1);
    });
}
