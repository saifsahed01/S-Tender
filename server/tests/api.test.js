import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import app from '../src/app.js';
import { pool } from '../src/config/db.js';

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
  const contentType = res.headers.get('content-type') || '';
  const body = contentType.includes('application/json')
    ? await res.json()
    : Buffer.from(await res.arrayBuffer());
  return { status: res.status, headers: res.headers, body };
}

test('End-to-end Sprint 1 API flow: auth -> tender -> quote -> version -> state machine -> bill -> challan -> PDF', async () => {
  // 1. Login seeded demo admin
  const login = await api('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@tenderflow.io', password: 'admin123' })
  });
  assert.equal(login.status, 200);
  assert.ok(login.body.token);
  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${login.body.token}`
  };

  // 2. Fetch clients & products
  const clientsRes = await api('/clients', { headers: authHeaders });
  assert.equal(clientsRes.status, 200);
  assert.ok(clientsRes.body.clients.length >= 3);
  const clientId = clientsRes.body.clients[0].id;

  const prodRes = await api('/products', { headers: authHeaders });
  assert.equal(prodRes.status, 200);
  assert.ok(prodRes.body.products.length >= 5);
  const prod = prodRes.body.products[0];

  // 3. Create new Tender
  const tenderRes = await api('/tenders', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      title: 'Integration Test Tender',
      client_id: clientId,
      reference_no: 'TEST-RFP-001'
    })
  });
  assert.equal(tenderRes.status, 201);
  const tenderId = tenderRes.body.tender.id;

  // 4. Create Quotation (v1) with serial numbers
  const quoteRes = await api('/documents', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      tender_id: tenderId,
      doc_type: 'QUOTATION',
      subject: 'Test Quote',
      items: [
        {
          product_id: prod.id,
          sku: prod.sku,
          product_name: prod.name,
          quantity: 2,
          unit_price: 5000,
          discount_type: 'PERCENT',
          discount_value: 10,
          tax_rate: 5,
          serial_numbers: ['SN-TEST-01', 'SN-TEST-02']
        }
      ]
    })
  });
  assert.equal(quoteRes.status, 201);
  const quoteId = quoteRes.body.document.id;
  assert.equal(quoteRes.body.document.current_version, 1);
  assert.equal(quoteRes.body.document.status, 'DRAFT');

  // 5. Save v2 iteration while preserving v1
  const v2Res = await api(`/documents/${quoteId}`, {
    method: 'PUT',
    headers: authHeaders,
    body: JSON.stringify({
      change_summary: 'Increased quantity to 3',
      items: [
        {
          product_id: prod.id,
          sku: prod.sku,
          product_name: prod.name,
          quantity: 3,
          unit_price: 5000,
          discount_type: 'PERCENT',
          discount_value: 10,
          tax_rate: 5,
          serial_numbers: ['SN-TEST-01', 'SN-TEST-02', 'SN-TEST-03']
        }
      ]
    })
  });
  assert.equal(v2Res.status, 200);
  assert.equal(v2Res.body.document.current_version, 2);
  assert.equal(v2Res.body.document.versions.length, 2);

  // 6. Reject invalid state transition DRAFT -> FINALIZED
  const invalidTrans = await api(`/documents/${quoteId}/transition`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ next_state: 'FINALIZED' })
  });
  assert.equal(invalidTrans.status, 400);

  // 7. Reject converting DRAFT quote to BILL
  const invalidConvert = await api(`/documents/${quoteId}/convert`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ target_type: 'BILL' })
  });
  assert.equal(invalidConvert.status, 400);

  // 8. Valid transitions DRAFT -> SENT -> APPROVED
  const sentRes = await api(`/documents/${quoteId}/transition`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ next_state: 'SENT' })
  });
  assert.equal(sentRes.status, 200);
  const appRes = await api(`/documents/${quoteId}/transition`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ next_state: 'APPROVED' })
  });
  assert.equal(appRes.status, 200);
  assert.equal(appRes.body.document.status, 'APPROVED');

  // 9. Convert Approved Quote -> Bill, finalize Bill, convert Bill -> Challan
  const billRes = await api(`/documents/${quoteId}/convert`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ target_type: 'BILL', po_reference: 'PO-991' })
  });
  assert.equal(billRes.status, 201);
  const billId = billRes.body.document.id;
  assert.equal(billRes.body.document.doc_type, 'BILL');
  assert.equal(billRes.body.document.source_document_id, quoteId);

  await api(`/documents/${billId}/transition`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ next_state: 'SENT' })
  });
  await api(`/documents/${billId}/transition`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ next_state: 'APPROVED' })
  });
  const finBill = await api(`/documents/${billId}/transition`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ next_state: 'FINALIZED' })
  });
  assert.equal(finBill.status, 200);

  const challanRes = await api(`/documents/${billId}/convert`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ target_type: 'CHALLAN', vehicle_no: 'DHK-1234' })
  });
  assert.equal(challanRes.status, 201);
  assert.equal(challanRes.body.document.doc_type, 'CHALLAN');

  // 10. Check Relational Document Tree on Tender
  const treeRes = await api(`/tenders/${tenderId}`, { headers: authHeaders });
  assert.equal(treeRes.status, 200);
  assert.equal(treeRes.body.documents.length, 3);
  assert.equal(treeRes.body.document_tree.length, 1);
  assert.equal(treeRes.body.document_tree[0].children[0].children[0].doc_type, 'CHALLAN');

  // 11. Generate PDF with Serial Number Manifest
  const pdfRes = await api(`/documents/${billId}/pdf?manifest=1`, { headers: authHeaders });
  assert.equal(pdfRes.status, 200);
  assert.ok(pdfRes.headers.get('content-type').includes('application/pdf'));
  assert.equal(pdfRes.body.subarray(0, 4).toString(), '%PDF');
});
