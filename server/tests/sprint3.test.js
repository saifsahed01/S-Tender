import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import app from '../src/app.js';
import { pool } from '../src/config/db.js';
import { calculateLandedAndWac } from '../src/services/procurementService.js';

let server;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  await pool.end();
});

async function api(path, options = {}) {
  const res = await fetch(`${baseUrl}/api${path}`, options);
  const ct = res.headers.get('content-type') || '';
  const body = ct.includes('application/json') ? await res.json().catch(() => ({})) : await res.text();
  return { status: res.status, body };
}

test('Landed Cost & WAC Engine allocates overhead proportionally and computes exact WAC', () => {
  const res = calculateLandedAndWac(
    [
      { sku: 'A', received_qty: 2, unit_cost: 100, existing_stock: 2, existing_wac: 80 },
      { sku: 'B', received_qty: 1, unit_cost: 200, existing_stock: 0, existing_wac: 0 }
    ],
    { freight_cost: 20, customs_cost: 20, insurance_cost: 0, handling_cost: 0 },
    'BY_VALUE'
  );

  // Goods total = 200 + 200 = 400. Overhead = 40 -> 20 to A, 20 to B.
  // A landed unit = (200+20)/2 = 110. New WAC A = (2*80 + 2*110) / 4 = 380/4 = 95
  // B landed unit = (200+20)/1 = 220. New WAC B = 220
  assert.equal(res.total_overhead, 40);
  assert.equal(res.total_landed_cost, 440);
  assert.equal(res.items[0].allocated_landed_cost, 20);
  assert.equal(res.items[0].landed_unit_cost, 110);
  assert.equal(res.items[0].new_wac, 95);
  assert.equal(res.items[1].landed_unit_cost, 220);
  assert.equal(res.items[1].new_wac, 220);
});

test('End-to-end Sprint 3 API: deficit detection -> auto PO -> CSV -> GRN/WAC -> vendor ledger & ageing -> AR/PDC -> GST report', async () => {
  const login = await api('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@tenderflow.io', password: 'admin123' })
  });
  assert.equal(login.status, 200);
  const auth = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${login.body.token}`
  };

  // 1. Create product with stock=2, cost=1000
  const sku = `S3-TEST-${Date.now()}`;
  const prodRes = await api('/products', {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({
      sku,
      name: 'Sprint 3 Test Switch',
      category: 'Networking',
      base_price: 1500,
      cost_price: 1000,
      tax_rate: 5,
      stock_on_hand: 2
    })
  });
  assert.equal(prodRes.status, 201);
  const prodId = prodRes.body.product.id;

  // 2. Create vendor with 2% TDS
  const vRes = await api('/finance/vendors', {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({
      name: `S3 Vendor ${Date.now()}`,
      opening_balance: 500,
      tds_rate: 2
    })
  });
  assert.equal(vRes.status, 201);
  const vendorId = vRes.body.vendor.id;

  // 3. Create Tender & Quotation demanding 5 units (shortage = 3)
  const clientsRes = await api('/clients', { headers: auth });
  const clientId = clientsRes.body.clients[0].id;
  const tenderRes = await api('/tenders', {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ title: 'Sprint 3 Procurement Tender', client_id: clientId })
  });
  const tenderId = tenderRes.body.tender.id;

  const qRes = await api('/documents', {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({
      tender_id: tenderId,
      doc_type: 'QUOTATION',
      items: [{ product_id: prodId, sku, product_name: 'Sprint 3 Test Switch', quantity: 5, unit_price: 1500, tax_rate: 5 }]
    })
  });
  assert.equal(qRes.status, 201);
  const quoteId = qRes.body.document.id;

  // 4. Deficit Detection Engine detects shortage of 3 units for this Tender
  const defRes = await api(`/procurement/deficits?tender_id=${tenderId}`, { headers: auth });
  assert.equal(defRes.status, 200);
  const s3Def = defRes.body.shortages_only.find((d) => d.product_id === prodId);
  assert.ok(s3Def);
  assert.equal(s3Def.shortage_qty, 3);

  // 5. Auto-generate buying list from deficit & export CSV
  const poGen = await api('/procurement/lists/generate-from-deficit', {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ tender_id: tenderId, vendor_id: vendorId })
  });
  assert.equal(poGen.status, 201);
  const poId = poGen.body.procurement.id;
  assert.equal(poGen.body.procurement.items[0].requested_qty, 3);

  const csvRes = await api(`/procurement/lists/${poId}/export-csv`, { headers: auth });
  assert.equal(csvRes.status, 200);
  assert.ok(csvRes.body.includes(sku));

  // Transition PENDING -> ORDERED
  const ordRes = await api(`/procurement/lists/${poId}/transition`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ next_status: 'ORDERED' })
  });
  assert.equal(ordRes.body.procurement.status, 'ORDERED');

  // 6. Receive GRN with 3 units @ 1200 + 300 freight -> landed_unit = 1300 -> new WAC = (2*1000 + 3*1300)/5 = 1180
  const grnRes = await api(`/procurement/lists/${poId}/receive`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({
      vendor_id: vendorId,
      invoice_number: `INV-S3-${Date.now()}`,
      freight_cost: 300,
      items: [{ product_id: prodId, received_qty: 3, unit_cost: 1200 }]
    })
  });
  assert.equal(grnRes.status, 201);

  const pAfter = await api(`/products?search=${sku}`, { headers: auth });
  assert.equal(pAfter.body.products[0].stock_on_hand, 5);
  assert.equal(pAfter.body.products[0].wac_cost, 1180);

  // 7. Vendor Ledger reflects opening(500) + invoice(3600) - 2% TDS(72) = 4028; post payment of 1000 -> 3028
  const ledPay = await api(`/finance/vendors/${vendorId}/ledger`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ entry_type: 'PAYMENT', amount: 1000, reference_no: 'EFT-S3' })
  });
  assert.equal(ledPay.status, 201);
  assert.equal(ledPay.body.vendor.current_balance, 3028);

  // 8. Approve Quote -> Convert to Final Bill -> Record PDC -> Clear PDC -> Bill becomes PAID
  await api(`/documents/${quoteId}/transition`, { method: 'POST', headers: auth, body: JSON.stringify({ next_state: 'SENT' }) });
  await api(`/documents/${quoteId}/transition`, { method: 'POST', headers: auth, body: JSON.stringify({ next_state: 'APPROVED' }) });

  const billRes = await api(`/documents/${quoteId}/convert`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ target_type: 'BILL' })
  });
  const billId = billRes.body.document.id;
  await api(`/documents/${billId}/transition`, { method: 'POST', headers: auth, body: JSON.stringify({ next_state: 'SENT' }) });
  await api(`/documents/${billId}/transition`, { method: 'POST', headers: auth, body: JSON.stringify({ next_state: 'APPROVED' }) });
  const finBill = await api(`/documents/${billId}/transition`, { method: 'POST', headers: auth, body: JSON.stringify({ next_state: 'FINALIZED' }) });
  const grandTotal = finBill.body.document.grand_total;

  const pdcRes = await api('/finance/receivables/receipts', {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({
      client_id: clientId,
      payment_method: 'CHEQUE_PDC',
      amount: grandTotal,
      pdc_cheque_no: 'CHQ-S3-99',
      pdc_date: '2026-12-31',
      allocations: [{ document_id: billId, allocated_amount: grandTotal }]
    })
  });
  assert.equal(pdcRes.status, 201);
  assert.equal(pdcRes.body.receipt.pdc_status, 'PENDING');

  // Bill remains UNPAID while PDC is pending
  let bCheck = await api(`/documents/${billId}`, { headers: auth });
  assert.equal(bCheck.body.document.payment_status, 'UNPAID');

  // Clear PDC -> Bill flips to PAID
  await api(`/finance/receivables/receipts/${pdcRes.body.receipt.id}/pdc`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ pdc_status: 'CLEARED' })
  });
  bCheck = await api(`/documents/${billId}`, { headers: auth });
  assert.equal(bCheck.body.document.payment_status, 'PAID');

  // 9. GST Report includes GSTR-1 IRN & HSN summary
  const gstRes = await api('/finance/tax/gst-report', { headers: auth });
  assert.equal(gstRes.status, 200);
  assert.ok(gstRes.body.gstr1_invoices.some((inv) => inv.document_id === billId && inv.irn.length === 32));
  assert.ok(gstRes.body.hsn_summary.length > 0);
});
