export const DOC_TYPES = ['QUOTATION', 'BILL', 'CHALLAN'];
export const DOC_STATES = ['DRAFT', 'SENT', 'APPROVED', 'FINALIZED', 'CANCELLED'];

/**
 * Explicit State Machine transitions:
 * Draft -> Sent -> Approved -> Finalized -> Cancelled
 * Plus controlled operational paths (Send back to Draft from Sent, Cancel from Draft/Sent/Approved).
 */
export const ALLOWED_TRANSITIONS = Object.freeze({
  DRAFT: ['SENT', 'CANCELLED'],
  SENT: ['APPROVED', 'DRAFT', 'CANCELLED'],
  APPROVED: ['FINALIZED', 'CANCELLED'],
  FINALIZED: [],
  CANCELLED: []
});

/**
 * Allowed Tri-Document conversions:
 * - QUOTATION (APPROVED or FINALIZED) -> BILL
 * - QUOTATION (APPROVED or FINALIZED) -> CHALLAN (for direct delivery orders)
 * - BILL (APPROVED or FINALIZED) -> CHALLAN
 */
export const CONVERSION_RULES = Object.freeze({
  QUOTATION: {
    allowedTargets: ['BILL', 'CHALLAN'],
    allowedSourceStates: ['APPROVED', 'FINALIZED']
  },
  BILL: {
    allowedTargets: ['CHALLAN'],
    allowedSourceStates: ['APPROVED', 'FINALIZED']
  },
  CHALLAN: {
    allowedTargets: [],
    allowedSourceStates: []
  }
});

export const DOC_PREFIXES = Object.freeze({
  QUOTATION: 'QT',
  BILL: 'BL',
  CHALLAN: 'CH',
  TENDER: 'TND',
  REVERSAL: 'REV',
  RMA: 'RMA',
  PO: 'PO',
  GRN: 'GRN',
  VENDOR: 'VND',
  RECEIPT: 'RCP'
});

export function getAllowedNextStates(currentState) {
  return ALLOWED_TRANSITIONS[currentState] || [];
}

export function validateTransition(currentState, nextState) {
  if (!DOC_STATES.includes(currentState)) {
    return { valid: false, reason: `Unknown current state: ${currentState}` };
  }
  if (!DOC_STATES.includes(nextState)) {
    return { valid: false, reason: `Unknown target state: ${nextState}` };
  }
  if (currentState === nextState) {
    return { valid: false, reason: `Document is already in ${currentState} state.` };
  }
  const allowed = ALLOWED_TRANSITIONS[currentState] || [];
  if (!allowed.includes(nextState)) {
    return {
      valid: false,
      reason: `Invalid state transition from ${currentState} to ${nextState}. Allowed: ${
        allowed.length ? allowed.join(', ') : 'none (terminal state)'
      }.`
    };
  }
  return { valid: true };
}

export function canEditDocument(status) {
  return status === 'DRAFT' || status === 'SENT';
}

export function validateConversion(sourceDoc, targetType) {
  if (!DOC_TYPES.includes(targetType)) {
    return { valid: false, reason: `Invalid target document type: ${targetType}` };
  }
  const rule = CONVERSION_RULES[sourceDoc.doc_type];
  if (!rule || !rule.allowedTargets.includes(targetType)) {
    return {
      valid: false,
      reason: `Cannot convert ${sourceDoc.doc_type} to ${targetType}.`
    };
  }
  if (!rule.allowedSourceStates.includes(sourceDoc.status)) {
    return {
      valid: false,
      reason: `${sourceDoc.doc_type} must be APPROVED or FINALIZED before converting to ${targetType} (currently ${sourceDoc.status}).`
    };
  }
  return { valid: true };
}

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

/**
 * Pure line-item & document totals calculator used by both API and tests.
 */
export function calculateDocumentTotals(rawItems = [], docDiscountType = 'PERCENT', docDiscountValue = 0) {
  let subtotal = 0;
  let itemTaxTotal = 0;

  const computedItems = rawItems.map((item, idx) => {
    const quantity = Math.max(0, Number(item.quantity || 0));
    const unitPrice = Math.max(0, Number(item.unit_price ?? item.unitPrice ?? 0));
    const discountType = item.discount_type === 'FLAT' ? 'FLAT' : 'PERCENT';
    const discountValue = Math.max(0, Number(item.discount_value ?? item.discountValue ?? 0));
    const taxRate = Math.max(0, Number(item.tax_rate ?? item.taxRate ?? 0));

    const lineGross = round2(quantity * unitPrice);
    const rawDiscount =
      discountType === 'FLAT' ? discountValue : round2((lineGross * discountValue) / 100);
    const lineDiscount = round2(Math.min(lineGross, rawDiscount));
    const taxableAmount = round2(lineGross - lineDiscount);
    const lineTax = round2((taxableAmount * taxRate) / 100);
    const lineTotal = round2(taxableAmount + lineTax);

    subtotal = round2(subtotal + taxableAmount);
    itemTaxTotal = round2(itemTaxTotal + lineTax);

    const serials = Array.isArray(item.serial_numbers)
      ? item.serial_numbers.map((s) => String(s).trim()).filter(Boolean)
      : Array.isArray(item.serial_numbers_json)
      ? item.serial_numbers_json.map((s) => String(s).trim()).filter(Boolean)
      : [];

    return {
      line_order: idx + 1,
      product_id: item.product_id || null,
      sku: String(item.sku || 'CUSTOM').trim(),
      product_name: String(item.product_name || item.name || 'Unnamed Item').trim(),
      description: item.description || '',
      unit: item.unit || 'pcs',
      quantity,
      unit_price: unitPrice,
      discount_type: discountType,
      discount_value: discountValue,
      tax_rate: taxRate,
      line_subtotal: lineGross,
      line_discount: lineDiscount,
      line_tax: lineTax,
      line_total: lineTotal,
      serial_numbers: serials,
      notes: item.notes || ''
    };
  });

  const normalizedDocDiscType = docDiscountType === 'FLAT' ? 'FLAT' : 'PERCENT';
  const normalizedDocDiscVal = Math.max(0, Number(docDiscountValue || 0));
  const rawDocDiscount =
    normalizedDocDiscType === 'FLAT'
      ? normalizedDocDiscVal
      : round2((subtotal * normalizedDocDiscVal) / 100);
  const discountTotal = round2(Math.min(subtotal, rawDocDiscount));

  // Scale tax proportionally if document-level discount is applied
  const discountFactor = subtotal > 0 ? (subtotal - discountTotal) / subtotal : 1;
  const taxTotal = round2(itemTaxTotal * discountFactor);
  const grandTotal = round2(subtotal - discountTotal + taxTotal);

  return {
    items: computedItems,
    subtotal,
    discount_total: discountTotal,
    tax_total: taxTotal,
    grand_total: grandTotal
  };
}
