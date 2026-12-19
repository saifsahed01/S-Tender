import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDocumentTotals,
  canEditDocument,
  validateConversion,
  validateTransition
} from '../src/services/stateMachine.js';

test('State machine enforces valid Draft -> Sent -> Approved -> Finalized -> Cancelled rules', () => {
  assert.equal(validateTransition('DRAFT', 'SENT').valid, true);
  assert.equal(validateTransition('SENT', 'APPROVED').valid, true);
  assert.equal(validateTransition('APPROVED', 'FINALIZED').valid, true);
  assert.equal(validateTransition('DRAFT', 'CANCELLED').valid, true);

  // Invalid jumps must be blocked
  assert.equal(validateTransition('DRAFT', 'APPROVED').valid, false);
  assert.equal(validateTransition('DRAFT', 'FINALIZED').valid, false);
  assert.equal(validateTransition('FINALIZED', 'DRAFT').valid, false);
  assert.equal(validateTransition('FINALIZED', 'CANCELLED').valid, false);
  assert.equal(validateTransition('CANCELLED', 'SENT').valid, false);
});

test('Editability lock prevents in-place editing of Approved/Finalized/Cancelled docs', () => {
  assert.equal(canEditDocument('DRAFT'), true);
  assert.equal(canEditDocument('SENT'), true);
  assert.equal(canEditDocument('APPROVED'), false);
  assert.equal(canEditDocument('FINALIZED'), false);
  assert.equal(canEditDocument('CANCELLED'), false);
});

test('Tri-Document conversion rules enforce Quotes -> Bills -> Challans', () => {
  assert.equal(validateConversion({ doc_type: 'QUOTATION', status: 'DRAFT' }, 'BILL').valid, false);
  assert.equal(validateConversion({ doc_type: 'QUOTATION', status: 'SENT' }, 'BILL').valid, false);
  assert.equal(validateConversion({ doc_type: 'QUOTATION', status: 'APPROVED' }, 'BILL').valid, true);
  assert.equal(validateConversion({ doc_type: 'QUOTATION', status: 'FINALIZED' }, 'CHALLAN').valid, true);
  assert.equal(validateConversion({ doc_type: 'BILL', status: 'FINALIZED' }, 'CHALLAN').valid, true);
  assert.equal(validateConversion({ doc_type: 'BILL', status: 'FINALIZED' }, 'QUOTATION').valid, false);
  assert.equal(validateConversion({ doc_type: 'CHALLAN', status: 'FINALIZED' }, 'BILL').valid, false);
});

test('POS document totals engine computes line discounts, doc discounts, taxes, and serials accurately', () => {
  const res = calculateDocumentTotals(
    [
      {
        sku: 'SW-01',
        product_name: 'Switch',
        quantity: 2,
        unit_price: 1000,
        discount_type: 'PERCENT',
        discount_value: 10,
        tax_rate: 10,
        serial_numbers: ['SN-1', 'SN-2']
      },
      {
        sku: 'CB-01',
        product_name: 'Cable',
        quantity: 1,
        unit_price: 200,
        discount_type: 'FLAT',
        discount_value: 0,
        tax_rate: 0
      }
    ],
    'FLAT',
    200
  );

  // Line 1: 2000 - 200 = 1800 taxable, 180 tax
  // Line 2: 200 taxable, 0 tax
  // Subtotal = 2000, doc discount = 200 => discountFactor = 1800/2000 = 0.9 => taxTotal = 180 * 0.9 = 162
  // Grand total = 2000 - 200 + 162 = 1962
  assert.equal(res.subtotal, 2000);
  assert.equal(res.discount_total, 200);
  assert.equal(res.tax_total, 162);
  assert.equal(res.grand_total, 1962);
  assert.deepEqual(res.items[0].serial_numbers, ['SN-1', 'SN-2']);
});
