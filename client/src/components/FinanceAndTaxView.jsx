import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, Plus, XCircle } from 'lucide-react';
import { apiRequest, formatMoney } from '../lib/api';
import { StatusBadge } from './Badge';

export default function FinanceAndTaxView({ currencySymbol = '৳', initialSubTab = 'vendors' }) {
  const [subTab, setSubTab] = useState(initialSubTab);
  const [vendors, setVendors] = useState([]);
  const [selectedVendorId, setSelectedVendorId] = useState(null);
  const [vendorDetail, setVendorDetail] = useState(null);
  const [receivables, setReceivables] = useState({ bills: [], receipts: [] });
  const [clients, setClients] = useState([]);
  const [gstReport, setGstReport] = useState(null);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  // Vendor Forms
  const [showAddVendor, setShowAddVendor] = useState(false);
  const [vendorForm, setVendorForm] = useState({
    name: '',
    tax_id: '',
    email: '',
    phone: '',
    payment_terms: 'Net 30',
    opening_balance: 0,
    tds_rate: 2
  });
  const [ledgerForm, setLedgerForm] = useState({
    entry_type: 'PAYMENT',
    amount: '',
    tds_amount: 0,
    reference_no: '',
    notes: ''
  });

  // AR Receipt Form
  const [showReceiptForm, setShowReceiptForm] = useState(false);
  const [receiptForm, setReceiptForm] = useState({
    client_id: '',
    document_id: '',
    payment_method: 'BANK_TRANSFER',
    amount: '',
    tds_deducted: 0,
    pdc_cheque_no: '',
    pdc_bank_name: '',
    pdc_date: '',
    reference_no: ''
  });

  const loadAll = async () => {
    try {
      const [vRes, arRes, cRes, gstRes] = await Promise.all([
        apiRequest('/finance/vendors'),
        apiRequest('/finance/receivables'),
        apiRequest('/clients'),
        apiRequest('/finance/tax/gst-report')
      ]);
      setVendors(vRes.vendors || []);
      setReceivables(arRes);
      setClients(cRes.clients || []);
      setGstReport(gstRes);

      if (!selectedVendorId && vRes.vendors?.length) {
        setSelectedVendorId(vRes.vendors[0].id);
      }
      if (arRes.bills?.length) {
        const selectedBill = arRes.bills.find((b) => String(b.id) === receiptForm.document_id);
        if (!selectedBill || selectedBill.balance_due <= 0) {
          const firstUnpaid = arRes.bills.find((b) => b.balance_due > 0) || arRes.bills[0];
          setReceiptForm((f) => ({
            ...f,
            client_id: String(firstUnpaid.client_id),
            document_id: String(firstUnpaid.id),
            amount: String(firstUnpaid.balance_due || firstUnpaid.grand_total)
          }));
        }
      } else if (!receiptForm.client_id && cRes.clients?.length) {
        setReceiptForm((f) => ({ ...f, client_id: String(cRes.clients[0].id) }));
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    if (!selectedVendorId) return;
    apiRequest(`/finance/vendors/${selectedVendorId}/ledger`)
      .then(setVendorDetail)
      .catch((err) => setFeedback({ type: 'error', text: err.message }));
  }, [selectedVendorId]);

  const handleCreateVendor = async (e) => {
    e.preventDefault();
    setFeedback({ type: '', text: '' });
    try {
      const res = await apiRequest('/finance/vendors', {
        method: 'POST',
        body: JSON.stringify({
          ...vendorForm,
          opening_balance: Number(vendorForm.opening_balance || 0),
          tds_rate: Number(vendorForm.tds_rate || 0)
        })
      });
      setShowAddVendor(false);
      setVendorForm({
        name: '',
        tax_id: '',
        email: '',
        phone: '',
        payment_terms: 'Net 30',
        opening_balance: 0,
        tds_rate: 2
      });
      setFeedback({ type: 'success', text: `Vendor ${res.vendor.name} created.` });
      await loadAll();
      setSelectedVendorId(res.vendor.id);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const handlePostLedgerEntry = async (e) => {
    e.preventDefault();
    if (!selectedVendorId) return;
    setFeedback({ type: '', text: '' });
    try {
      const res = await apiRequest(`/finance/vendors/${selectedVendorId}/ledger`, {
        method: 'POST',
        body: JSON.stringify({
          ...ledgerForm,
          amount: Number(ledgerForm.amount),
          tds_amount: Number(ledgerForm.tds_amount || 0)
        })
      });
      setVendorDetail(res);
      setLedgerForm({ entry_type: 'PAYMENT', amount: '', tds_amount: 0, reference_no: '', notes: '' });
      setFeedback({ type: 'success', text: 'Vendor ledger entry posted.' });
      loadAll();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const handleRecordReceipt = async (e) => {
    e.preventDefault();
    setFeedback({ type: '', text: '' });
    try {
      const res = await apiRequest('/finance/receivables/receipts', {
        method: 'POST',
        body: JSON.stringify({
          client_id: Number(receiptForm.client_id),
          payment_method: receiptForm.payment_method,
          amount: Number(receiptForm.amount),
          tds_deducted: Number(receiptForm.tds_deducted || 0),
          pdc_cheque_no: receiptForm.pdc_cheque_no || null,
          pdc_bank_name: receiptForm.pdc_bank_name || null,
          pdc_date: receiptForm.pdc_date || null,
          reference_no: receiptForm.reference_no,
          allocations: receiptForm.document_id
            ? [{ document_id: Number(receiptForm.document_id), allocated_amount: Number(receiptForm.amount) }]
            : []
        })
      });
      setShowReceiptForm(false);
      setFeedback({
        type: 'success',
        text: `Recorded receipt ${res.receipt.receipt_number} (${res.receipt.payment_method}).`
      });
      loadAll();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const handlePdcAction = async (receiptId, pdcStatus) => {
    if (
      pdcStatus === 'BOUNCED' &&
      !window.confirm('Mark this Post-Dated Cheque as BOUNCED? This will revert the bill balance.')
    ) {
      return;
    }
    setFeedback({ type: '', text: '' });
    try {
      await apiRequest(`/finance/receivables/receipts/${receiptId}/pdc`, {
        method: 'POST',
        body: JSON.stringify({ pdc_status: pdcStatus })
      });
      setFeedback({ type: 'success', text: `PDC updated to ${pdcStatus}.` });
      loadAll();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const downloadGstrJson = () => {
    if (!gstReport) return;
    const blob = new Blob([JSON.stringify(gstReport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `GSTR1-GSTR3B-export.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-neutral-900">
            Finance, Payables &amp; Tax Compliance
          </h1>
          <p className="text-xs text-neutral-500 mt-0.5">
            Wholesale vendor ledgers, ageing, bill-wise AR collections, PDCs &amp; GST/TDS reporting
          </p>
        </div>

        <div className="flex items-center gap-2">
          {subTab === 'vendors' && (
            <button
              onClick={() => setShowAddVendor(!showAddVendor)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-900 text-white text-xs font-medium"
            >
              <Plus className="w-3.5 h-3.5" /> Add Vendor
            </button>
          )}
          {subTab === 'receivables' && (
            <button
              onClick={() => setShowReceiptForm(!showReceiptForm)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-900 text-white text-xs font-medium"
            >
              <Plus className="w-3.5 h-3.5" /> Record Receipt / PDC
            </button>
          )}
          {subTab === 'gst' && (
            <button
              onClick={downloadGstrJson}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-900 text-white text-xs font-medium"
            >
              <Download className="w-3.5 h-3.5" /> Export GSTR-1 / 3B JSON
            </button>
          )}
        </div>
      </div>

      {feedback.text && (
        <div
          className={`px-4 py-2.5 rounded-xl border text-xs font-medium ${
            feedback.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-700'
              : 'bg-emerald-50 border-emerald-200 text-emerald-700'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Main Card with Underline Tabs */}
      <div className="bg-white rounded-xl border border-neutral-200/90 overflow-hidden">
        <div className="px-5 pt-3.5 flex items-center gap-6 border-b border-neutral-200/80">
          {[
            { id: 'vendors', label: `Vendor Ledger & Ageing (${vendors.length})` },
            { id: 'receivables', label: `Accounts Receivable & PDC (${receivables.bills.length})` },
            { id: 'gst', label: 'GST / Tax Compliance (GSTR-1 & 3B)' }
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id)}
              className={`pb-3 text-xs font-medium border-b-2 -mb-px transition ${
                subTab === t.id
                  ? 'border-neutral-900 text-neutral-900'
                  : 'border-transparent text-neutral-500 hover:text-neutral-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* 1. VENDOR LEDGER & PAYABLES */}
        {subTab === 'vendors' && (
          <div className="space-y-0">
            {showAddVendor && (
              <form
                onSubmit={handleCreateVendor}
                className="p-4 border-b border-neutral-200 bg-[#FCFCFD] grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
              >
                <div>
                  <label className="block text-[10px] text-neutral-500 mb-1">Vendor Name *</label>
                  <input
                    required
                    placeholder="Vendor Name"
                    value={vendorForm.name}
                    onChange={(e) => setVendorForm({ ...vendorForm, name: e.target.value })}
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-neutral-500 mb-1">Tax / GSTIN / BIN</label>
                  <input
                    placeholder="Tax ID"
                    value={vendorForm.tax_id}
                    onChange={(e) => setVendorForm({ ...vendorForm, tax_id: e.target.value })}
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-neutral-500 mb-1">Email</label>
                  <input
                    type="email"
                    placeholder="vendor@example.com"
                    value={vendorForm.email}
                    onChange={(e) => setVendorForm({ ...vendorForm, email: e.target.value })}
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-neutral-500 mb-1">Phone</label>
                  <input
                    placeholder="Phone"
                    value={vendorForm.phone}
                    onChange={(e) => setVendorForm({ ...vendorForm, phone: e.target.value })}
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-neutral-500 mb-1">Payment Terms</label>
                  <input
                    placeholder="Net 30"
                    value={vendorForm.payment_terms}
                    onChange={(e) => setVendorForm({ ...vendorForm, payment_terms: e.target.value })}
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-neutral-500 mb-1">Opening Payable</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="0.00"
                    value={vendorForm.opening_balance}
                    onChange={(e) => setVendorForm({ ...vendorForm, opening_balance: e.target.value })}
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-neutral-500 mb-1">TDS %</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="2"
                    value={vendorForm.tds_rate}
                    onChange={(e) => setVendorForm({ ...vendorForm, tds_rate: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
                  />
                </div>
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-neutral-900 text-white text-xs font-medium"
                >
                  Save Vendor
                </button>
              </form>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-neutral-200/80">
              {/* Vendor Selector */}
              <div className="lg:col-span-4 divide-y divide-neutral-100">
                {vendors.map((v) => (
                  <button
                    key={v.id}
                    onClick={() => setSelectedVendorId(v.id)}
                    className={`w-full text-left px-4 py-3.5 transition ${
                      selectedVendorId === v.id
                        ? 'bg-neutral-50 border-l-2 border-l-neutral-900'
                        : 'hover:bg-neutral-50/60'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[11px] text-neutral-400">{v.vendor_code}</span>
                      <span className="text-[11px] text-neutral-400">TDS {v.tds_rate}%</span>
                    </div>
                    <div className="font-medium text-xs text-neutral-900 mt-0.5">{v.name}</div>
                    <div className="mt-1.5 flex items-center justify-between text-xs">
                      <span className="text-[11px] text-neutral-400">{v.payment_terms}</span>
                      <span className="font-mono font-semibold text-neutral-900 tabular-nums">
                        {formatMoney(v.current_balance, currencySymbol)}
                      </span>
                    </div>
                  </button>
                ))}
                {vendors.length === 0 && (
                  <div className="py-12 px-4 text-center text-xs text-neutral-400">
                    No vendors added yet.
                  </div>
                )}
              </div>

              {/* Vendor Ledger & Ageing */}
              <div className="lg:col-span-8 p-5 space-y-5">
                {vendorDetail ? (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-neutral-200 border border-neutral-200 rounded-xl bg-[#FCFCFD]">
                      <div className="p-3">
                        <div className="text-[10px] text-neutral-400">0–30 Days</div>
                        <div className="text-xs font-mono font-semibold mt-0.5 tabular-nums">
                          {formatMoney(vendorDetail.ageing.current_0_30, currencySymbol)}
                        </div>
                      </div>
                      <div className="p-3">
                        <div className="text-[10px] text-neutral-400">31–60 Days</div>
                        <div className="text-xs font-mono font-semibold mt-0.5 tabular-nums">
                          {formatMoney(vendorDetail.ageing.days_31_60, currencySymbol)}
                        </div>
                      </div>
                      <div className="p-3">
                        <div className="text-[10px] text-neutral-400">61–90 Days</div>
                        <div className="text-xs font-mono font-semibold mt-0.5 tabular-nums">
                          {formatMoney(vendorDetail.ageing.days_61_90, currencySymbol)}
                        </div>
                      </div>
                      <div className="p-3">
                        <div className="text-[10px] text-neutral-400">90+ Days</div>
                        <div className="text-xs font-mono font-semibold text-rose-600 mt-0.5 tabular-nums">
                          {formatMoney(vendorDetail.ageing.over_90, currencySymbol)}
                        </div>
                      </div>
                    </div>

                    <form
                      onSubmit={handlePostLedgerEntry}
                      className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-center p-3 rounded-xl border border-neutral-200 bg-[#FAFAFA]"
                    >
                      <select
                        value={ledgerForm.entry_type}
                        onChange={(e) => setLedgerForm({ ...ledgerForm, entry_type: e.target.value })}
                        className="px-2 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
                      >
                        <option value="PAYMENT">Payment</option>
                        <option value="ADVANCE">Advance</option>
                        <option value="PURCHASE_INVOICE">Purchase Invoice</option>
                        <option value="DEBIT_NOTE">Debit Note</option>
                        <option value="CREDIT_NOTE">Credit Note</option>
                      </select>
                      <input
                        required
                        type="number"
                        min="0.01"
                        step="any"
                        placeholder="Amount"
                        value={ledgerForm.amount}
                        onChange={(e) => setLedgerForm({ ...ledgerForm, amount: e.target.value })}
                        className="px-2.5 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
                      />
                      <input
                        type="number"
                        min="0"
                        step="any"
                        placeholder="TDS amt"
                        value={ledgerForm.tds_amount}
                        onChange={(e) => setLedgerForm({ ...ledgerForm, tds_amount: e.target.value })}
                        className="px-2.5 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
                      />
                      <input
                        placeholder="Ref # (EFT/Cheque)"
                        value={ledgerForm.reference_no}
                        onChange={(e) => setLedgerForm({ ...ledgerForm, reference_no: e.target.value })}
                        className="px-2.5 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
                      />
                      <input
                        placeholder="Notes"
                        value={ledgerForm.notes}
                        onChange={(e) => setLedgerForm({ ...ledgerForm, notes: e.target.value })}
                        className="px-2.5 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
                      />
                      <button
                        type="submit"
                        className="px-3 py-1.5 rounded-lg bg-neutral-900 text-white text-xs font-medium"
                      >
                        Post Entry
                      </button>
                    </form>

                    <div className="overflow-x-auto border border-neutral-200 rounded-xl">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="text-left text-[11px] font-medium text-neutral-400 border-b border-neutral-100 bg-[#FCFCFD]">
                            <th className="px-3 py-2">Date</th>
                            <th className="px-3 py-2">Type &amp; Ref</th>
                            <th className="px-3 py-2 text-right">Debit (-)</th>
                            <th className="px-3 py-2 text-right">Credit (+)</th>
                            <th className="px-3 py-2 text-right">Balance</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100">
                          {vendorDetail.ledger.map((row) => (
                            <tr key={row.id}>
                              <td className="px-3 py-2 text-neutral-500">
                                {String(row.entry_date).slice(0, 10)}
                              </td>
                              <td className="px-3 py-2">
                                <div className="font-medium text-neutral-900">
                                  {row.entry_type} · {row.reference_no}
                                </div>
                                <div className="text-[11px] text-neutral-400">{row.notes}</div>
                              </td>
                              <td className="px-3 py-2 text-right font-mono text-emerald-700 tabular-nums">
                                {row.debit_amount > 0 ? Number(row.debit_amount).toFixed(2) : '—'}
                              </td>
                              <td className="px-3 py-2 text-right font-mono text-neutral-800 tabular-nums">
                                {row.credit_amount > 0 ? Number(row.credit_amount).toFixed(2) : '—'}
                              </td>
                              <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                                {formatMoney(row.running_balance, currencySymbol)}
                              </td>
                            </tr>
                          ))}
                          {vendorDetail.ledger.length === 0 && (
                            <tr>
                              <td colSpan={5} className="py-10 text-center text-neutral-400">
                                No ledger entries for this vendor yet.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : (
                  <div className="py-12 text-center text-xs text-neutral-400">
                    Select a vendor to inspect ledger &amp; ageing.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* 2. ACCOUNTS RECEIVABLE & PDC */}
        {subTab === 'receivables' && (
          <div className="space-y-4">
            {showReceiptForm && (
              <form
                onSubmit={handleRecordReceipt}
                className="p-4 border-b border-neutral-200 bg-[#FCFCFD] grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
              >
                <div>
                  <label className="block text-[11px] font-medium text-neutral-500 mb-1">
                    {receivables.bills.length > 0 ? 'Bill Allocation' : 'Client'}
                  </label>
                  {receivables.bills.length > 0 ? (
                    <select
                      value={receiptForm.document_id}
                      onChange={(e) => {
                        const b = receivables.bills.find((x) => String(x.id) === e.target.value);
                        setReceiptForm({
                          ...receiptForm,
                          document_id: e.target.value,
                          client_id: b ? String(b.client_id) : receiptForm.client_id,
                          amount: b ? String(b.balance_due || b.grand_total) : receiptForm.amount
                        });
                      }}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
                    >
                      {receivables.bills.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.doc_number} ({b.client_name}) — Due: {b.balance_due}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <select
                      required
                      value={receiptForm.client_id}
                      onChange={(e) => setReceiptForm({ ...receiptForm, client_id: e.target.value })}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
                    >
                      {clients.length === 0 && <option value="">No clients yet</option>}
                      {clients.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-neutral-500 mb-1">
                    Method
                  </label>
                  <select
                    value={receiptForm.payment_method}
                    onChange={(e) =>
                      setReceiptForm({
                        ...receiptForm,
                        payment_method: e.target.value,
                        pdc_cheque_no: '',
                        pdc_bank_name: '',
                        pdc_date: '',
                        reference_no: ''
                      })
                    }
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
                  >
                    <option value="BANK_TRANSFER">Bank Transfer / RTGS</option>
                    <option value="CHEQUE_PDC">Post-Dated Cheque (PDC)</option>
                    <option value="CASH">Cash</option>
                    <option value="ONLINE">Online</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-neutral-500 mb-1">
                    Amount
                  </label>
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="any"
                    value={receiptForm.amount}
                    onChange={(e) => setReceiptForm({ ...receiptForm, amount: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-neutral-500 mb-1">
                    TDS Deducted
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={receiptForm.tds_deducted}
                    onChange={(e) => setReceiptForm({ ...receiptForm, tds_deducted: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-neutral-500 mb-1">
                    {receiptForm.payment_method === 'CHEQUE_PDC' ? 'Cheque #' : 'Reference #'}
                  </label>
                  <input
                    value={
                      receiptForm.payment_method === 'CHEQUE_PDC'
                        ? receiptForm.pdc_cheque_no
                        : receiptForm.reference_no
                    }
                    onChange={(e) =>
                      receiptForm.payment_method === 'CHEQUE_PDC'
                        ? setReceiptForm({ ...receiptForm, pdc_cheque_no: e.target.value })
                        : setReceiptForm({ ...receiptForm, reference_no: e.target.value })
                    }
                    placeholder="Reference or Cheque #"
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
                  />
                </div>
                {receiptForm.payment_method === 'CHEQUE_PDC' && (
                  <>
                    <input
                      placeholder="Bank Name"
                      value={receiptForm.pdc_bank_name}
                      onChange={(e) => setReceiptForm({ ...receiptForm, pdc_bank_name: e.target.value })}
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
                    />
                    <input
                      type="date"
                      value={receiptForm.pdc_date}
                      onChange={(e) => setReceiptForm({ ...receiptForm, pdc_date: e.target.value })}
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
                    />
                  </>
                )}
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-neutral-900 text-white text-xs font-medium"
                >
                  Save Receipt
                </button>
              </form>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[11px] font-medium text-neutral-400 border-b border-neutral-100 bg-[#FCFCFD]">
                    <th className="px-5 py-2.5">Bill # &amp; Tender</th>
                    <th className="px-4 py-2.5">Client</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Billed</th>
                    <th className="px-4 py-2.5 text-right">Collected</th>
                    <th className="px-4 py-2.5 text-right">PDC Pending</th>
                    <th className="px-5 py-2.5 text-right">Balance Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {receivables.bills.map((b) => (
                    <tr key={b.id} className="hover:bg-neutral-50/70">
                      <td className="px-5 py-3 font-mono font-medium text-neutral-900">
                        {b.doc_number} · <span className="text-neutral-400">{b.tender_code}</span>
                      </td>
                      <td className="px-4 py-3 text-neutral-800">{b.client_name}</td>
                      <td className="px-4 py-3">
                        <StatusBadge status={b.payment_status} />
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {formatMoney(b.grand_total, currencySymbol)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-emerald-700 tabular-nums">
                        {formatMoney(b.collected_amount, currencySymbol)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-amber-700 tabular-nums">
                        {formatMoney(b.pdc_pending_amount, currencySymbol)}
                      </td>
                      <td className="px-5 py-3 text-right font-mono font-semibold text-neutral-900 tabular-nums">
                        {formatMoney(b.balance_due, currencySymbol)}
                      </td>
                    </tr>
                  ))}
                  {receivables.bills.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-neutral-400">
                        No active bills found for accounts receivable.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Receipt & PDC Register */}
            <div className="p-5 border-t border-neutral-200 space-y-2.5 bg-[#FCFCFD]">
              <div className="text-[11px] font-medium uppercase tracking-wider text-neutral-400">
                Receipts &amp; PDC Clearing Register ({receivables.receipts.length})
              </div>
              <div className="divide-y divide-neutral-200 border border-neutral-200 rounded-xl bg-white">
                {receivables.receipts.map((r) => (
                  <div key={r.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-neutral-900">
                          {r.receipt_number}
                        </span>
                        <span className="text-neutral-500">· {r.payment_method}</span>
                        {r.pdc_status !== 'N/A' && <StatusBadge status={r.pdc_status} />}
                      </div>
                      <div className="text-[11px] text-neutral-500 mt-0.5">
                        {r.client_name} · Allocations: {r.allocation_summary || 'Unallocated'}
                        {r.pdc_cheque_no ? ` · Cheque ${r.pdc_cheque_no} (${r.pdc_bank_name || ''})` : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="font-mono font-semibold text-neutral-900 tabular-nums">
                        {formatMoney(r.amount, currencySymbol)}
                      </span>
                      {r.pdc_status === 'PENDING' && (
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => handlePdcAction(r.id, 'CLEARED')}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-emerald-200 text-emerald-700 hover:bg-emerald-50 text-[11px]"
                          >
                            <CheckCircle2 className="w-3 h-3" /> Clear PDC
                          </button>
                          <button
                            onClick={() => handlePdcAction(r.id, 'BOUNCED')}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-rose-200 text-rose-700 hover:bg-rose-50 text-[11px]"
                          >
                            <XCircle className="w-3 h-3" /> Bounce
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
                {receivables.receipts.length === 0 && (
                  <div className="py-10 text-center text-xs text-neutral-400">
                    No receipts recorded yet.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* 3. GST & TAX COMPLIANCE */}
        {subTab === 'gst' && gstReport && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-neutral-200/80 border-b border-neutral-200/80 bg-[#FCFCFD]">
              <div className="p-4">
                <div className="text-[11px] text-neutral-500">Outward taxable (GSTR-3B)</div>
                <div className="text-base font-semibold text-neutral-900 mt-1 tabular-nums">
                  {formatMoney(gstReport.gstr3b_summary.outward_taxable_supplies, currencySymbol)}
                </div>
              </div>
              <div className="p-4">
                <div className="text-[11px] text-neutral-500">Output Tax (CGST + SGST)</div>
                <div className="text-base font-semibold text-neutral-900 mt-1 tabular-nums">
                  {formatMoney(gstReport.gstr3b_summary.outward_total_tax, currencySymbol)}
                </div>
              </div>
              <div className="p-4">
                <div className="text-[11px] text-neutral-500">Eligible ITC (Purchases)</div>
                <div className="text-base font-semibold text-emerald-700 mt-1 tabular-nums">
                  {formatMoney(gstReport.gstr3b_summary.eligible_itc_estimate, currencySymbol)}
                </div>
              </div>
              <div className="p-4">
                <div className="text-[11px] text-neutral-500">Vendor / Client TDS</div>
                <div className="text-base font-semibold text-neutral-900 mt-1 tabular-nums">
                  {formatMoney(
                    gstReport.gstr3b_summary.vendor_tds_deducted +
                      gstReport.gstr3b_summary.client_tds_deducted,
                    currencySymbol
                  )}
                </div>
              </div>
            </div>

            <div className="px-5 space-y-2">
              <div className="text-[11px] font-medium uppercase tracking-wider text-neutral-400">
                GSTR-1 E-Invoice &amp; IRN Register
              </div>
              <div className="overflow-x-auto border border-neutral-200 rounded-xl">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-[11px] font-medium text-neutral-400 border-b border-neutral-100 bg-[#FCFCFD]">
                      <th className="px-4 py-2">Invoice #</th>
                      <th className="px-4 py-2">Client &amp; GSTIN/BIN</th>
                      <th className="px-4 py-2">E-Invoice IRN</th>
                      <th className="px-4 py-2 text-right">Taxable</th>
                      <th className="px-4 py-2 text-right">CGST</th>
                      <th className="px-4 py-2 text-right">SGST</th>
                      <th className="px-4 py-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {gstReport.gstr1_invoices.map((inv) => (
                      <tr key={inv.document_id}>
                        <td className="px-4 py-2.5 font-mono font-medium text-neutral-900">
                          {inv.doc_number}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="text-neutral-900">{inv.client_name}</div>
                          <div className="text-[11px] font-mono text-neutral-400">
                            {inv.client_gstin}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[10px] text-neutral-500">
                          {inv.irn.slice(0, 16)}…
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {inv.taxable_value.toFixed(2)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {inv.cgst.toFixed(2)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {inv.sgst.toFixed(2)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums">
                          {formatMoney(inv.grand_total, currencySymbol)}
                        </td>
                      </tr>
                    ))}
                    {gstReport.gstr1_invoices.length === 0 && (
                      <tr>
                        <td colSpan={7} className="py-10 text-center text-neutral-400">
                          No approved or finalized tax bills for GSTR-1 yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="px-5 pb-5 space-y-2">
              <div className="text-[11px] font-medium uppercase tracking-wider text-neutral-400">
                HSN / SAC Tax Summary
              </div>
              <div className="overflow-x-auto border border-neutral-200 rounded-xl">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-[11px] font-medium text-neutral-400 border-b border-neutral-100 bg-[#FCFCFD]">
                      <th className="px-4 py-2">HSN / SAC</th>
                      <th className="px-4 py-2 text-right">Rate %</th>
                      <th className="px-4 py-2 text-right">Qty</th>
                      <th className="px-4 py-2 text-right">Taxable Value</th>
                      <th className="px-4 py-2 text-right">Total Tax</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {gstReport.hsn_summary.map((h, i) => (
                      <tr key={i}>
                        <td className="px-4 py-2 font-mono font-medium text-neutral-900">
                          {h.hsn_sac_code}
                        </td>
                        <td className="px-4 py-2 text-right font-mono">{h.tax_rate}%</td>
                        <td className="px-4 py-2 text-right font-mono">{h.total_qty}</td>
                        <td className="px-4 py-2 text-right font-mono tabular-nums">
                          {formatMoney(h.taxable_value, currencySymbol)}
                        </td>
                        <td className="px-4 py-2 text-right font-mono font-semibold tabular-nums">
                          {formatMoney(h.total_tax, currencySymbol)}
                        </td>
                      </tr>
                    ))}
                    {gstReport.hsn_summary.length === 0 && (
                      <tr>
                        <td colSpan={5} className="py-10 text-center text-neutral-400">
                          No HSN/SAC tax summary rows yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
