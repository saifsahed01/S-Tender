import crypto from 'crypto';
import { pool, withTransaction } from '../config/db.js';
import { nextSequenceNumber } from './sequenceService.js';
import { recordAudit } from './auditService.js';

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

/**
 * 3.3 Vendors & Payables Ledger
 */
export async function listVendorsWithBalances(organizationId) {
  const [vendors] = await pool.query(
    `SELECT v.*,
            COALESCE((
              SELECT SUM(vle.credit_amount - vle.debit_amount)
              FROM vendor_ledger_entries vle
              WHERE vle.vendor_id = v.id
            ), 0) AS ledger_net
     FROM vendors v
     WHERE v.organization_id = ?
     ORDER BY v.name ASC`,
    [organizationId]
  );

  return vendors.map((v) => ({
    ...v,
    current_balance: round2(Number(v.opening_balance || 0) + Number(v.ledger_net || 0))
  }));
}

export async function createVendor(organizationId, userId, payload) {
  const { name, tax_id, email, phone, address, payment_terms = 'Net 30', opening_balance = 0, tds_rate = 0, notes = '' } = payload;
  if (!name || !name.trim()) {
    const err = new Error('Vendor name is required.');
    err.status = 400;
    throw err;
  }

  return withTransaction(async (conn) => {
    const vendorCode = await nextSequenceNumber(conn, organizationId, 'VENDOR');
    const [ins] = await conn.query(
      `INSERT INTO vendors (
        organization_id, vendor_code, name, tax_id, email, phone, address,
        payment_terms, opening_balance, tds_rate, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        organizationId,
        vendorCode,
        name.trim(),
        tax_id || null,
        email || null,
        phone || null,
        address || null,
        payment_terms,
        Number(opening_balance || 0),
        Number(tds_rate || 0),
        notes || null
      ]
    );

    if (Number(opening_balance || 0) > 0) {
      await conn.query(
        `INSERT INTO vendor_ledger_entries (
          organization_id, vendor_id, entry_date, entry_type, reference_no,
          debit_amount, credit_amount, notes, created_by
        ) VALUES (?, ?, CURDATE(), 'OPENING_BALANCE', ?, 0, ?, 'Opening payable balance', ?)`,
        [organizationId, ins.insertId, vendorCode, Number(opening_balance), userId]
      );
    }

    const [rows] = await conn.query(`SELECT * FROM vendors WHERE id = ?`, [ins.insertId]);
    return { ...rows[0], current_balance: Number(opening_balance || 0) };
  });
}

export async function getVendorLedgerDetails(organizationId, vendorId) {
  const [vRows] = await pool.query(
    `SELECT * FROM vendors WHERE id = ? AND organization_id = ?`,
    [vendorId, organizationId]
  );
  if (!vRows.length) {
    const err = new Error('Vendor not found.');
    err.status = 404;
    throw err;
  }
  const vendor = vRows[0];

  const [entries] = await pool.query(
    `SELECT vle.*, pl.po_number
     FROM vendor_ledger_entries vle
     LEFT JOIN procurement_lists pl ON pl.id = vle.procurement_id
     WHERE vle.vendor_id = ? AND vle.organization_id = ?
     ORDER BY vle.entry_date ASC, vle.id ASC`,
    [vendorId, organizationId]
  );

  // Running balance (exclude double-counting opening_balance if stored in entries)
  const hasOpeningRow = entries.some((e) => e.entry_type === 'OPENING_BALANCE');
  let running = hasOpeningRow ? 0 : Number(vendor.opening_balance || 0);
  const ledger = entries.map((e) => {
    running = round2(running + Number(e.credit_amount || 0) - Number(e.debit_amount || 0));
    return { ...e, running_balance: running };
  });

  // Compute Payables Ageing Buckets across unpaid invoice credits vs total debits (FIFO)
  const totalDebits = entries.reduce((s, e) => s + Number(e.debit_amount || 0), 0);
  let remainingDebitsToApply = totalDebits;
  const ageing = { current_0_30: 0, days_31_60: 0, days_61_90: 0, over_90: 0 };
  const paymentSchedule = [];
  const now = Date.now();

  for (const e of entries) {
    const credit = Number(e.credit_amount || 0);
    if (credit <= 0) continue;
    const paidAgainstThis = Math.min(credit, remainingDebitsToApply);
    remainingDebitsToApply = round2(remainingDebitsToApply - paidAgainstThis);
    const unpaid = round2(credit - paidAgainstThis);
    if (unpaid <= 0) continue;

    const refDate = new Date(e.due_date || e.entry_date);
    const ageDays = Math.floor((now - refDate.getTime()) / 86400000);
    if (ageDays <= 30) ageing.current_0_30 = round2(ageing.current_0_30 + unpaid);
    else if (ageDays <= 60) ageing.days_31_60 = round2(ageing.days_31_60 + unpaid);
    else if (ageDays <= 90) ageing.days_61_90 = round2(ageing.days_61_90 + unpaid);
    else ageing.over_90 = round2(ageing.over_90 + unpaid);

    paymentSchedule.push({
      entry_id: e.id,
      reference_no: e.reference_no,
      due_date: e.due_date || e.entry_date,
      unpaid_amount: unpaid,
      overdue_days: Math.max(0, ageDays)
    });
  }

  return {
    vendor: { ...vendor, current_balance: running },
    ledger,
    ageing,
    payment_schedule: paymentSchedule
  };
}

export async function postVendorLedgerEntry(organizationId, userId, vendorId, payload) {
  const { entry_type, amount, tds_amount = 0, reference_no = '', entry_date = null, due_date = null, notes = '' } = payload;
  const allowedTypes = ['PURCHASE_INVOICE', 'PAYMENT', 'ADVANCE', 'DEBIT_NOTE', 'CREDIT_NOTE', 'TDS_DEDUCTION'];
  if (!allowedTypes.includes(entry_type) || Number(amount) <= 0) {
    const err = new Error('Valid entry_type and positive amount are required.');
    err.status = 400;
    throw err;
  }

  const isCredit = ['PURCHASE_INVOICE', 'CREDIT_NOTE'].includes(entry_type);
  const debit = isCredit ? 0 : Number(amount);
  const credit = isCredit ? Number(amount) : 0;
  const today = new Date().toISOString().slice(0, 10);

  await pool.query(
    `INSERT INTO vendor_ledger_entries (
      organization_id, vendor_id, entry_date, due_date, entry_type, reference_no,
      debit_amount, credit_amount, tds_amount, notes, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      organizationId,
      vendorId,
      entry_date || today,
      due_date || null,
      entry_type,
      reference_no || `${entry_type.slice(0, 3)}-${Date.now().toString().slice(-5)}`,
      debit,
      credit,
      Number(tds_amount || 0),
      notes || null,
      userId
    ]
  );

  await recordAudit(pool, {
    organizationId,
    userId,
    entityType: 'VENDOR_LEDGER',
    entityId: Number(vendorId),
    action: entry_type,
    afterValue: { amount: Number(amount), tds_amount, reference_no }
  });

  return getVendorLedgerDetails(organizationId, vendorId);
}

/**
 * 3.5 Accounts Receivable, Receipt Allocation & PDC Tracking
 */
async function syncBillPaymentStatus(conn, documentId) {
  const [billRows] = await conn.query(
    `SELECT id, grand_total FROM documents WHERE id = ? AND doc_type = 'BILL'`,
    [documentId]
  );
  if (!billRows.length) return;
  const grandTotal = Number(billRows[0].grand_total || 0);

  const [allocRows] = await conn.query(
    `SELECT COALESCE(SUM(ara.allocated_amount), 0) AS collected
     FROM ar_receipt_allocations ara
     JOIN ar_receipts ar ON ar.id = ara.receipt_id
     WHERE ara.document_id = ? AND ar.pdc_status IN ('N/A', 'CLEARED')`,
    [documentId]
  );
  const collected = Number(allocRows[0]?.collected || 0);
  const status = collected <= 0 ? 'UNPAID' : collected >= grandTotal - 0.01 ? 'PAID' : 'PARTIAL';

  await conn.query(`UPDATE documents SET payment_status = ? WHERE id = ?`, [status, documentId]);
}

export async function getReceivablesOverview(organizationId) {
  const [bills] = await pool.query(
    `SELECT d.id, d.doc_number, d.tender_id, d.status, d.payment_status, d.issue_date, d.due_date,
            d.grand_total, d.subtotal, d.tax_total, t.tender_code, c.id AS client_id, c.name AS client_name,
            COALESCE((
              SELECT SUM(ara.allocated_amount)
              FROM ar_receipt_allocations ara
              JOIN ar_receipts ar ON ar.id = ara.receipt_id
              WHERE ara.document_id = d.id AND ar.pdc_status IN ('N/A', 'CLEARED')
            ), 0) AS collected_amount,
            COALESCE((
              SELECT SUM(ara.allocated_amount)
              FROM ar_receipt_allocations ara
              JOIN ar_receipts ar ON ar.id = ara.receipt_id
              WHERE ara.document_id = d.id AND ar.pdc_status = 'PENDING'
            ), 0) AS pdc_pending_amount
     FROM documents d
     JOIN tenders t ON t.id = d.tender_id
     JOIN clients c ON c.id = t.client_id
     WHERE d.organization_id = ? AND d.doc_type = 'BILL' AND d.status != 'CANCELLED'
     ORDER BY d.issue_date DESC, d.id DESC`,
    [organizationId]
  );

  const [receipts] = await pool.query(
    `SELECT ar.*, c.name AS client_name,
            (SELECT GROUP_CONCAT(CONCAT(d.doc_number, ':', ara.allocated_amount) SEPARATOR ', ')
             FROM ar_receipt_allocations ara
             JOIN documents d ON d.id = ara.document_id
             WHERE ara.receipt_id = ar.id) AS allocation_summary
     FROM ar_receipts ar
     JOIN clients c ON c.id = ar.client_id
     WHERE ar.organization_id = ?
     ORDER BY ar.payment_date DESC, ar.id DESC`,
    [organizationId]
  );

  const enrichedBills = bills.map((b) => {
    const balance = Math.max(0, round2(Number(b.grand_total) - Number(b.collected_amount)));
    return {
      ...b,
      collected_amount: round2(b.collected_amount),
      pdc_pending_amount: round2(b.pdc_pending_amount),
      balance_due: balance
    };
  });

  return { bills: enrichedBills, receipts };
}

export async function recordArReceipt(organizationId, userId, payload) {
  const {
    client_id,
    payment_date,
    payment_method = 'BANK_TRANSFER',
    amount,
    tds_deducted = 0,
    tcs_collected = 0,
    pdc_cheque_no = null,
    pdc_bank_name = null,
    pdc_date = null,
    reference_no = '',
    notes = '',
    allocations = []
  } = payload;

  if (!client_id || Number(amount) <= 0) {
    const err = new Error('client_id and positive receipt amount are required.');
    err.status = 400;
    throw err;
  }

  return withTransaction(async (conn) => {
    const receiptNumber = await nextSequenceNumber(conn, organizationId, 'RECEIPT');
    const today = new Date().toISOString().slice(0, 10);
    const pdcStatus = payment_method === 'CHEQUE_PDC' ? 'PENDING' : 'N/A';

    const [ins] = await conn.query(
      `INSERT INTO ar_receipts (
        organization_id, receipt_number, client_id, payment_date, payment_method,
        amount, tds_deducted, tcs_collected, pdc_cheque_no, pdc_bank_name,
        pdc_date, pdc_status, reference_no, notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        organizationId,
        receiptNumber,
        client_id,
        payment_date || today,
        payment_method,
        Number(amount),
        Number(tds_deducted || 0),
        Number(tcs_collected || 0),
        pdc_cheque_no || null,
        pdc_bank_name || null,
        pdc_date || null,
        pdcStatus,
        reference_no || receiptNumber,
        notes || null,
        userId
      ]
    );

    const receiptId = ins.insertId;
    for (const al of allocations) {
      if (!al.document_id || Number(al.allocated_amount) <= 0) continue;
      await conn.query(
        `INSERT INTO ar_receipt_allocations (receipt_id, document_id, allocated_amount)
         VALUES (?, ?, ?)`,
        [receiptId, al.document_id, Number(al.allocated_amount)]
      );
      await syncBillPaymentStatus(conn, al.document_id);
    }

    await recordAudit(conn, {
      organizationId,
      userId,
      entityType: 'AR_RECEIPT',
      entityId: receiptId,
      action: 'RECORD_RECEIPT',
      afterValue: { receipt_number: receiptNumber, amount, pdc_status: pdcStatus, allocations }
    });

    const [rows] = await conn.query(`SELECT * FROM ar_receipts WHERE id = ?`, [receiptId]);
    return rows[0];
  });
}

export async function updatePdcStatus(organizationId, userId, receiptId, pdcStatus) {
  if (!['CLEARED', 'BOUNCED'].includes(pdcStatus)) {
    const err = new Error('PDC status must be CLEARED or BOUNCED.');
    err.status = 400;
    throw err;
  }

  return withTransaction(async (conn) => {
    const [rows] = await conn.query(
      `SELECT * FROM ar_receipts WHERE id = ? AND organization_id = ?`,
      [receiptId, organizationId]
    );
    if (!rows.length) {
      const err = new Error('Receipt not found.');
      err.status = 404;
      throw err;
    }

    await conn.query(`UPDATE ar_receipts SET pdc_status = ? WHERE id = ?`, [pdcStatus, receiptId]);
    const [allocs] = await conn.query(
      `SELECT document_id FROM ar_receipt_allocations WHERE receipt_id = ?`,
      [receiptId]
    );
    for (const a of allocs) {
      await syncBillPaymentStatus(conn, a.document_id);
    }

    await recordAudit(conn, {
      organizationId,
      userId,
      entityType: 'AR_RECEIPT',
      entityId: receiptId,
      action: 'UPDATE_PDC_STATUS',
      beforeValue: { pdc_status: rows[0].pdc_status },
      afterValue: { pdc_status: pdcStatus }
    });

    const [updated] = await conn.query(`SELECT * FROM ar_receipts WHERE id = ?`, [receiptId]);
    return updated[0];
  });
}

/**
 * 3.5 GST / Tax Compliance Engine (HSN/SAC, CGST/SGST split, e-Invoice IRN, GSTR-1 & GSTR-3B)
 */
export async function getTaxComplianceReport(organizationId) {
  const [bills] = await pool.query(
    `SELECT d.id, d.doc_number, d.issue_date, d.status, d.subtotal, d.discount_total, d.tax_total, d.grand_total,
            c.name AS client_name, c.tax_id AS client_gstin, t.tender_code
     FROM documents d
     JOIN tenders t ON t.id = d.tender_id
     JOIN clients c ON c.id = t.client_id
     WHERE d.organization_id = ? AND d.doc_type = 'BILL' AND d.status IN ('APPROVED', 'FINALIZED')
     ORDER BY d.issue_date DESC`,
    [organizationId]
  );

  const [billItems] = await pool.query(
    `SELECT di.document_id, di.sku, di.product_name, di.quantity, di.line_subtotal, di.line_discount, di.line_tax, di.tax_rate,
            COALESCE(p.hsn_sac_code, '8517') AS hsn_sac_code
     FROM document_items di
     JOIN documents d ON d.id = di.document_id
     LEFT JOIN products p ON p.id = di.product_id
     WHERE d.organization_id = ? AND d.doc_type = 'BILL' AND d.status IN ('APPROVED', 'FINALIZED')`,
    [organizationId]
  );

  const hsnSummaryMap = new Map();
  for (const it of billItems) {
    const key = `${it.hsn_sac_code}_${it.tax_rate}`;
    if (!hsnSummaryMap.has(key)) {
      hsnSummaryMap.set(key, {
        hsn_sac_code: it.hsn_sac_code,
        tax_rate: Number(it.tax_rate || 0),
        total_qty: 0,
        taxable_value: 0,
        cgst_amount: 0,
        sgst_amount: 0,
        total_tax: 0
      });
    }
    const row = hsnSummaryMap.get(key);
    const taxable = round2(Number(it.line_subtotal) - Number(it.line_discount));
    const tax = Number(it.line_tax || 0);
    row.total_qty = round2(row.total_qty + Number(it.quantity));
    row.taxable_value = round2(row.taxable_value + taxable);
    row.cgst_amount = round2(row.cgst_amount + tax / 2);
    row.sgst_amount = round2(row.sgst_amount + tax / 2);
    row.total_tax = round2(row.total_tax + tax);
  }

  const [tdsRows] = await pool.query(
    `SELECT COALESCE(SUM(tds_amount), 0) AS total_vendor_tds FROM vendor_ledger_entries WHERE organization_id = ?`,
    [organizationId]
  );
  const [arTaxRows] = await pool.query(
    `SELECT COALESCE(SUM(tds_deducted), 0) AS total_client_tds, COALESCE(SUM(tcs_collected), 0) AS total_tcs_collected
     FROM ar_receipts WHERE organization_id = ?`,
    [organizationId]
  );
  const [inputGstRows] = await pool.query(
    `SELECT COALESCE(SUM(total_goods_cost), 0) AS total_purchases FROM goods_receipts WHERE organization_id = ?`,
    [organizationId]
  );

  const eInvoices = bills.map((b) => {
    const irn = crypto
      .createHash('sha256')
      .update(`${organizationId}:${b.doc_number}:${b.grand_total}`)
      .digest('hex')
      .slice(0, 32)
      .toUpperCase();
    return {
      document_id: b.id,
      doc_number: b.doc_number,
      issue_date: b.issue_date,
      client_name: b.client_name,
      client_gstin: b.client_gstin || 'UNREGISTERED',
      taxable_value: round2(Number(b.subtotal) - Number(b.discount_total)),
      cgst: round2(Number(b.tax_total) / 2),
      sgst: round2(Number(b.tax_total) / 2),
      total_tax: round2(b.tax_total),
      grand_total: round2(b.grand_total),
      irn
    };
  });

  const outputTaxable = eInvoices.reduce((s, e) => s + e.taxable_value, 0);
  const outputTax = eInvoices.reduce((s, e) => s + e.total_tax, 0);
  const inputTaxCreditEst = round2(Number(inputGstRows[0]?.total_purchases || 0) * 0.05);

  return {
    gstr1_invoices: eInvoices,
    hsn_summary: Array.from(hsnSummaryMap.values()),
    gstr3b_summary: {
      outward_taxable_supplies: round2(outputTaxable),
      outward_cgst: round2(outputTax / 2),
      outward_sgst: round2(outputTax / 2),
      outward_total_tax: round2(outputTax),
      eligible_itc_estimate: inputTaxCreditEst,
      net_tax_payable: Math.max(0, round2(outputTax - inputTaxCreditEst)),
      vendor_tds_deducted: round2(tdsRows[0]?.total_vendor_tds || 0),
      client_tds_deducted: round2(arTaxRows[0]?.total_client_tds || 0),
      tcs_collected: round2(arTaxRows[0]?.total_tcs_collected || 0)
    }
  };
}
