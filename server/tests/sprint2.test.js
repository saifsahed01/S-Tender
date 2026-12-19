import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import app from '../src/app.js';
import { pool } from '../src/config/db.js';
import { validateSerialTransition } from '../src/services/inventoryService.js';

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
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

test('Serial lifecycle state machine validates legal warehouse transitions', () => {
  assert.equal(validateSerialTransition('RECEIVED', 'RESERVED').valid, true);
  assert.equal(validateSerialTransition('RESERVED', 'ALLOCATED').valid, true);
  assert.equal(validateSerialTransition('ALLOCATED', 'DISPATCHED').valid, true);
  assert.equal(validateSerialTransition('DISPATCHED', 'INSTALLED').valid, true);
  assert.equal(validateSerialTransition('INSTALLED', 'RETURNED').valid, true);
  assert.equal(validateSerialTransition('DEFECTIVE', 'WRITTEN_OFF').valid, true);

  // Invalid jumps
  assert.equal(validateSerialTransition('RECEIVED', 'INSTALLED').valid, false);
  assert.equal(validateSerialTransition('WRITTEN_OFF', 'RECEIVED').valid, false);
});

test('End-to-end Sprint 2 API: receive -> quote soft-reserve -> final bill hard-deduct -> challan serials -> immutable reversal -> RMA quarantine & repair', async () => {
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

  // Create isolated test product so numbers are deterministic
  const sku = `S2-TEST-${Date.now()}`;
  const serialA = `SN-S2-${Date.now()}-A`;
  const serialB = `SN-S2-${Date.now()}-B`;

  const pRes = await api('/products', {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({
      sku,
      name: 'Sprint 2 Test Router',
      category: 'Networking',
      base_price: 10000,
      tax_rate: 5,
      is_serialized: true,
      min_stock_threshold: 3,
      stock_on_hand: 0
    })
  });
  assert.equal(pRes.status, 201);
  const prodId = pRes.body.product.id;

  // 1. Receive 4 units with 2 tracked serials
  const rcvRes = await api('/inventory/receive', {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({
      product_id: prodId,
      quantity: 4,
      serial_numbers: [serialA, serialB],
      batch_ref: 'TEST-BATCH-S2'
    })
  });
  assert.equal(rcvRes.status, 201);
  assert.equal(rcvRes.body.product.stock_on_hand, 4);

  // 2. Create Tender & Quotation for 2 units (with serialA, serialB)
  const clientsRes = await api('/clients', { headers: auth });
  const clientId = clientsRes.body.clients[0].id;
  const tenderRes = await api('/tenders', {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ title: 'Sprint 2 Inventory Test Tender', client_id: clientId })
  });
  const tenderId = tenderRes.body.tender.id;

  const qRes = await api('/documents', {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({
      tender_id: tenderId,
      doc_type: 'QUOTATION',
      items: [
        {
          product_id: prodId,
          sku,
          product_name: 'Sprint 2 Test Router',
          quantity: 2,
          unit_price: 10000,
          tax_rate: 5,
          serial_numbers: [serialA, serialB]
        }
      ]
    })
  });
  const quoteId = qRes.body.document.id;

  // Approve Quote -> triggers SOFT_RESERVE of 2 units + serials -> RESERVED + threshold alert (ATP = 2 <= min 3)
  await api(`/documents/${quoteId}/transition`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ next_state: 'SENT' })
  });
  await api(`/documents/${quoteId}/transition`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ next_state: 'APPROVED' })
  });

  let inv = await api('/inventory/overview', { headers: auth });
  let prodSnap = inv.body.products.find((p) => p.id === prodId);
  assert.equal(prodSnap.stock_on_hand, 4);
  assert.equal(prodSnap.reserved_stock, 2);
  assert.equal(prodSnap.available_to_promise, 2);
  assert.ok(inv.body.alerts.some((a) => a.product_id === prodId));

  let serRes = await api(`/inventory/serials?search=${serialA}`, { headers: auth });
  assert.equal(serRes.body.serials[0].status, 'RESERVED');

  // 3. Convert Quote -> Bill -> Finalize Bill -> releases soft-reserve & HARD_DEDUCTS 2 units
  const billRes = await api(`/documents/${quoteId}/convert`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ target_type: 'BILL' })
  });
  const billId = billRes.body.document.id;

  await api(`/documents/${billId}/transition`, { method: 'POST', headers: auth, body: JSON.stringify({ next_state: 'SENT' }) });
  await api(`/documents/${billId}/transition`, { method: 'POST', headers: auth, body: JSON.stringify({ next_state: 'APPROVED' }) });
  await api(`/documents/${billId}/transition`, { method: 'POST', headers: auth, body: JSON.stringify({ next_state: 'FINALIZED' }) });

  inv = await api('/inventory/overview', { headers: auth });
  prodSnap = inv.body.products.find((p) => p.id === prodId);
  assert.equal(prodSnap.stock_on_hand, 2);
  assert.equal(prodSnap.reserved_stock, 0);
  assert.equal(prodSnap.available_to_promise, 2);

  serRes = await api(`/inventory/serials?search=${serialA}`, { headers: auth });
  assert.equal(serRes.body.serials[0].status, 'ALLOCATED');

  // 4. Convert Bill -> Challan -> SENT (DISPATCHED) -> FINALIZED (INSTALLED)
  const chRes = await api(`/documents/${billId}/convert`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ target_type: 'CHALLAN' })
  });
  const chId = chRes.body.document.id;

  await api(`/documents/${chId}/transition`, { method: 'POST', headers: auth, body: JSON.stringify({ next_state: 'SENT' }) });
  serRes = await api(`/inventory/serials?search=${serialA}`, { headers: auth });
  assert.equal(serRes.body.serials[0].status, 'DISPATCHED');

  await api(`/documents/${chId}/transition`, { method: 'POST', headers: auth, body: JSON.stringify({ next_state: 'APPROVED' }) });
  await api(`/documents/${chId}/transition`, { method: 'POST', headers: auth, body: JSON.stringify({ next_state: 'FINALIZED' }) });
  serRes = await api(`/inventory/serials?search=${serialA}`, { headers: auth });
  assert.equal(serRes.body.serials[0].status, 'INSTALLED');

  // 5. Immutable Stock Reversal (return 1 GOOD unit serialA against Finalized Bill)
  const revRes = await api('/inventory/reversals', {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({
      document_id: billId,
      reversal_type: 'SALES_RETURN',
      reason: 'Client reduced site node count by 1',
      items: [
        {
          product_id: prodId,
          quantity: 1,
          unit_price: 10000,
          condition: 'GOOD',
          serial_numbers: [serialA]
        }
      ]
    })
  });
  assert.equal(revRes.status, 201);
  assert.equal(revRes.body.reversal.financial_credit_amount, 10000);

  inv = await api('/inventory/overview', { headers: auth });
  prodSnap = inv.body.products.find((p) => p.id === prodId);
  assert.equal(prodSnap.stock_on_hand, 3);
  serRes = await api(`/inventory/serials?search=${serialA}`, { headers: auth });
  assert.equal(serRes.body.serials[0].status, 'RETURNED');

  // 6. Defective Stock Isolation & RMA Resolution (quarantine 1 unit -> defective_stock=1, stock_on_hand=2 -> repair -> restored!)
  const rmaCreate = await api('/inventory/rma', {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({
      product_id: prodId,
      quantity: 1,
      reason_code: 'TRANSIT_DAMAGE',
      vendor_name: 'Cisco Dist',
      evidence_note: 'Fan chassis bent'
    })
  });
  assert.equal(rmaCreate.status, 201);
  const rmaId = rmaCreate.body.rma.id;

  inv = await api('/inventory/overview', { headers: auth });
  prodSnap = inv.body.products.find((p) => p.id === prodId);
  assert.equal(prodSnap.stock_on_hand, 2);
  assert.equal(prodSnap.defective_stock, 1);

  const rmaResolve = await api(`/inventory/rma/${rmaId}/resolve`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ resolution_type: 'REPAIR' })
  });
  assert.equal(rmaResolve.status, 200);
  assert.equal(rmaResolve.body.rma.status, 'REPAIRED_RESTOCKED');

  inv = await api('/inventory/overview', { headers: auth });
  prodSnap = inv.body.products.find((p) => p.id === prodId);
  assert.equal(prodSnap.stock_on_hand, 3);
  assert.equal(prodSnap.defective_stock, 0);
});
