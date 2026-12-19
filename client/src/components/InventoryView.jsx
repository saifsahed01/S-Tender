import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Bell, Plus, RefreshCw, RotateCcw, X } from 'lucide-react';
import { apiRequest, formatMoney } from '../lib/api';
import { StatusBadge } from './Badge';

export default function InventoryView({ currencySymbol = '৳', initialSubTab = 'stock' }) {
  const [data, setData] = useState({
    products: [],
    reservations: [],
    alerts: [],
    movements: [],
    reversals: []
  });
  const [finalBills, setFinalBills] = useState([]);
  const [subTab, setSubTab] = useState(initialSubTab);
  const [showReceive, setShowReceive] = useState(false);
  const [showReversal, setShowReversal] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  // Receive Stock Form
  const [rcvForm, setRcvForm] = useState({
    product_id: '',
    quantity: 1,
    serialsText: '',
    batch_ref: '',
    notes: ''
  });

  // Immutable Reversal Form
  const [revForm, setRevForm] = useState({
    document_id: '',
    reversal_type: 'SALES_RETURN',
    reason: '',
    product_id: '',
    quantity: 1,
    unit_price: 0,
    condition: 'GOOD',
    serialsText: ''
  });

  const load = async () => {
    try {
      const [invRes, docsRes] = await Promise.all([
        apiRequest('/inventory/overview'),
        apiRequest('/documents?doc_type=BILL&status=FINALIZED')
      ]);
      setData(invRes);
      setFinalBills(docsRes.documents || []);
      if (!rcvForm.product_id && invRes.products?.length) {
        setRcvForm((f) => ({ ...f, product_id: String(invRes.products[0].id) }));
      }
      if (!revForm.product_id && invRes.products?.length) {
        setRevForm((f) => ({
          ...f,
          product_id: String(invRes.products[0].id),
          unit_price: Number(invRes.products[0].base_price || 0)
        }));
      }
      if (!revForm.document_id && docsRes.documents?.length) {
        setRevForm((f) => ({ ...f, document_id: String(docsRes.documents[0].id) }));
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    load();
  }, []);

  const summary = useMemo(() => {
    const totalOnHand = data.products.reduce((s, p) => s + Number(p.stock_on_hand || 0), 0);
    const totalReserved = data.products.reduce((s, p) => s + Number(p.reserved_stock || 0), 0);
    const totalAtp = data.products.reduce((s, p) => s + Number(p.available_to_promise || 0), 0);
    const totalDefective = data.products.reduce((s, p) => s + Number(p.defective_stock || 0), 0);
    return { totalOnHand, totalReserved, totalAtp, totalDefective };
  }, [data.products]);

  const handleReceive = async (e) => {
    e.preventDefault();
    setFeedback({ type: '', text: '' });
    try {
      const serials = rcvForm.serialsText
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      await apiRequest('/inventory/receive', {
        method: 'POST',
        body: JSON.stringify({
          product_id: Number(rcvForm.product_id),
          quantity: Number(rcvForm.quantity),
          serial_numbers: serials,
          batch_ref: rcvForm.batch_ref,
          notes: rcvForm.notes
        })
      });
      setShowReceive(false);
      setRcvForm((f) => ({ ...f, quantity: 1, serialsText: '', batch_ref: '', notes: '' }));
      setFeedback({ type: 'success', text: 'Stock receipt & serial registration recorded.' });
      load();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const handleReleaseReserve = async (id) => {
    setFeedback({ type: '', text: '' });
    try {
      await apiRequest(`/inventory/reservations/${id}/release`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Released from Inventory Reservations Grid' })
      });
      setFeedback({ type: 'success', text: 'Soft reservation released back to Available to Promise.' });
      load();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const handleCreateReversal = async (e) => {
    e.preventDefault();
    setFeedback({ type: '', text: '' });
    try {
      await apiRequest('/inventory/reversals', {
        method: 'POST',
        body: JSON.stringify({
          document_id: Number(revForm.document_id),
          reversal_type: revForm.reversal_type,
          reason: revForm.reason,
          items: [
            {
              product_id: Number(revForm.product_id),
              quantity: Number(revForm.quantity),
              unit_price: Number(revForm.unit_price),
              condition: revForm.condition,
              serial_numbers: revForm.serialsText
                .split(/[\n,]+/)
                .map((s) => s.trim())
                .filter(Boolean)
            }
          ]
        })
      });
      setShowReversal(false);
      setRevForm((f) => ({ ...f, reason: '', serialsText: '' }));
      setFeedback({
        type: 'success',
        text: 'Immutable reversal entry posted without altering original transactions.'
      });
      load();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const handleSyncAlerts = async (channel = 'IN_APP') => {
    setFeedback({ type: '', text: '' });
    try {
      await apiRequest('/inventory/alerts/sync', {
        method: 'POST',
        body: JSON.stringify({ channel })
      });
      setFeedback({ type: 'success', text: `Threshold alerts synced (${channel} dispatch logged).` });
      load();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const handleAckAlert = async (id) => {
    try {
      await apiRequest(`/inventory/alerts/${id}/acknowledge`, { method: 'POST' });
      load();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-neutral-900">
            Inventory &amp; Stock Control
          </h1>
          <p className="text-xs text-neutral-500 mt-0.5">
            Stage-defined reservations, ATP availability, immutable reversals, and threshold alerts
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowReversal(!showReversal)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-xs font-medium text-neutral-700"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Stock Reversal
          </button>
          <button
            onClick={() => setShowReceive(!showReceive)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-medium"
          >
            <Plus className="w-3.5 h-3.5" /> Receive Stock
          </button>
        </div>
      </div>

      {feedback.text && (
        <div
          className={`px-4 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
            feedback.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-700'
              : 'bg-emerald-50 border-emerald-200 text-emerald-700'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback({ type: '', text: '' })}
            aria-label="Dismiss message"
            className="opacity-70 hover:opacity-100"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {showReceive && (
        <form
          onSubmit={handleReceive}
          className="p-4 rounded-xl bg-white border border-neutral-200 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
        >
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Product SKU</label>
            <select
              value={rcvForm.product_id}
              onChange={(e) => setRcvForm({ ...rcvForm, product_id: e.target.value })}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
            >
              {data.products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.sku} — {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Quantity</label>
            <input
              type="number"
              min="1"
              value={rcvForm.quantity}
              onChange={(e) => setRcvForm({ ...rcvForm, quantity: e.target.value })}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-neutral-200"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Batch Ref</label>
            <input
              value={rcvForm.batch_ref}
              onChange={(e) => setRcvForm({ ...rcvForm, batch_ref: e.target.value })}
              placeholder="BATCH-2026-02"
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-neutral-200"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">
              Serial Numbers (comma or newline separated, optional)
            </label>
            <input
              value={rcvForm.serialsText}
              onChange={(e) => setRcvForm({ ...rcvForm, serialsText: e.target.value })}
              placeholder="SN-1001, SN-1002..."
              className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-neutral-200"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-1.5 rounded-lg bg-neutral-900 text-white text-xs font-medium"
          >
            Post Receipt
          </button>
        </form>
      )}

      {showReversal && (
        <form
          onSubmit={handleCreateReversal}
          className="p-4 rounded-xl bg-white border border-neutral-200 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
        >
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">
              Finalized Bill
            </label>
            <select
              required
              value={revForm.document_id}
              onChange={(e) => setRevForm({ ...revForm, document_id: e.target.value })}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
            >
              <option value="">
                {finalBills.length === 0 ? 'No finalized bills available' : 'Select finalized bill...'}
              </option>
              {finalBills.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.doc_number} — {b.client_name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Product</label>
            <select
              value={revForm.product_id}
              onChange={(e) => {
                const prod = data.products.find((p) => String(p.id) === e.target.value);
                setRevForm({
                  ...revForm,
                  product_id: e.target.value,
                  unit_price: prod ? Number(prod.base_price) : 0
                });
              }}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
            >
              {data.products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.sku} — {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Condition</label>
            <select
              value={revForm.condition}
              onChange={(e) => setRevForm({ ...revForm, condition: e.target.value })}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
            >
              <option value="GOOD">GOOD (Restock)</option>
              <option value="DEFECTIVE">DEFECTIVE (Quarantine)</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Return Qty</label>
            <input
              type="number"
              min="1"
              value={revForm.quantity}
              onChange={(e) => setRevForm({ ...revForm, quantity: e.target.value })}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-neutral-200"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Unit price</label>
            <input
              type="number"
              min="0"
              step="any"
              value={revForm.unit_price}
              onChange={(e) => setRevForm({ ...revForm, unit_price: e.target.value })}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-neutral-200 tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Reason *</label>
            <input
              required
              value={revForm.reason}
              onChange={(e) => setRevForm({ ...revForm, reason: e.target.value })}
              placeholder="Reversal / Return reason"
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-neutral-200"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Serials (optional)</label>
            <input
              value={revForm.serialsText}
              onChange={(e) => setRevForm({ ...revForm, serialsText: e.target.value })}
              placeholder="SN-1001, SN-1002"
              className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-neutral-200"
            />
          </div>
          <button
            type="submit"
            disabled={finalBills.length === 0}
            className="px-4 py-1.5 rounded-lg bg-neutral-900 disabled:opacity-50 text-white text-xs font-medium"
          >
            Create Reversal
          </button>
        </form>
      )}

      {/* 4-column segmented KPI strip */}
      <div className="bg-white rounded-xl border border-neutral-200/90 overflow-hidden">
        <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-neutral-200/80 border-b border-neutral-200/80 bg-[#FCFCFD]">
          <div className="p-4">
            <div className="text-[11px] text-neutral-500">Physical on hand</div>
            <div className="text-base font-semibold text-neutral-900 mt-1 tabular-nums">
              {summary.totalOnHand} units
            </div>
          </div>
          <div className="p-4">
            <div className="text-[11px] text-neutral-500">Soft-reserved (Quotes)</div>
            <div className="text-base font-semibold text-amber-700 mt-1 tabular-nums">
              {summary.totalReserved} units
            </div>
          </div>
          <div className="p-4">
            <div className="text-[11px] text-neutral-500">Available to promise</div>
            <div className="text-base font-semibold text-emerald-700 mt-1 tabular-nums">
              {summary.totalAtp} units
            </div>
          </div>
          <div className="p-4">
            <div className="text-[11px] text-neutral-500">Defective quarantined</div>
            <div className="text-base font-semibold text-rose-700 mt-1 tabular-nums">
              {summary.totalDefective} units
            </div>
          </div>
        </div>

        {/* Underline Tabs */}
        <div className="px-5 pt-3 flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200/80">
          <div className="flex items-center gap-6 overflow-x-auto">
            {[
              { id: 'stock', label: 'Stock & ATP' },
              { id: 'reservations', label: `Reservation Grid (${data.reservations.length})` },
              { id: 'reversals', label: `Reversals & Ledger (${data.reversals.length + data.movements.length})` },
              { id: 'alerts', label: `Threshold Alerts (${data.alerts.length})` }
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setSubTab(t.id)}
                className={`pb-3 text-xs font-medium border-b-2 -mb-px whitespace-nowrap transition ${
                  subTab === t.id
                    ? 'border-neutral-900 text-neutral-900'
                    : 'border-transparent text-neutral-500 hover:text-neutral-800'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {subTab === 'alerts' && (
            <div className="flex items-center gap-2 pb-2">
              <button
                onClick={() => handleSyncAlerts('TELEGRAM')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-neutral-200 text-[11px] text-neutral-700 hover:bg-neutral-50"
              >
                <Bell className="w-3 h-3" /> Test Telegram Alert
              </button>
              <button
                onClick={() => handleSyncAlerts('IN_APP')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-neutral-200 text-[11px] text-neutral-700 hover:bg-neutral-50"
              >
                <RefreshCw className="w-3 h-3" /> Recalculate
              </button>
            </div>
          )}
        </div>

        {subTab === 'stock' && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[11px] font-medium text-neutral-400 border-b border-neutral-100 bg-[#FCFCFD]">
                  <th className="px-5 py-2.5">SKU &amp; Product</th>
                  <th className="px-4 py-2.5 text-right">On Hand</th>
                  <th className="px-4 py-2.5 text-right">Reserved</th>
                  <th className="px-4 py-2.5 text-right">ATP</th>
                  <th className="px-4 py-2.5 text-right">Defective</th>
                  <th className="px-4 py-2.5 text-right">Min / Max</th>
                  <th className="px-4 py-2.5 text-right">Open Demand</th>
                  <th className="px-5 py-2.5 text-right">Suggested Reorder</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {data.products.map((p) => {
                  const low = p.available_to_promise <= p.min_stock_threshold;
                  return (
                    <tr key={p.id} className="hover:bg-neutral-50/70">
                      <td className="px-5 py-3">
                        <div className="font-medium text-neutral-900">{p.name}</div>
                        <div className="text-[11px] font-mono text-neutral-400">
                          {p.sku} · {p.category}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {p.stock_on_hand}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-amber-700">
                        {p.reserved_stock}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono font-semibold tabular-nums ${
                          low ? 'text-rose-600' : 'text-emerald-700'
                        }`}
                      >
                        {p.available_to_promise}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-rose-600">
                        {p.defective_stock}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-neutral-500 tabular-nums">
                        {p.min_stock_threshold} / {p.max_stock_threshold}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-neutral-600 tabular-nums">
                        {p.open_quote_demand}
                      </td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums">
                        {p.suggested_reorder_qty > 0 ? (
                          <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 font-medium">
                            +{p.suggested_reorder_qty} {p.unit}
                          </span>
                        ) : (
                          <span className="text-neutral-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {data.products.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-neutral-400">
                      No products in inventory yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {subTab === 'reservations' && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[11px] font-medium text-neutral-400 border-b border-neutral-100 bg-[#FCFCFD]">
                  <th className="px-5 py-2.5">Tender &amp; Document</th>
                  <th className="px-4 py-2.5">SKU &amp; Product</th>
                  <th className="px-4 py-2.5 text-right">Qty</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Expires</th>
                  <th className="px-5 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {data.reservations.map((r) => (
                  <tr key={r.id} className="hover:bg-neutral-50/70">
                    <td className="px-5 py-3">
                      <div className="font-mono font-medium text-neutral-900">
                        {r.tender_code} · {r.doc_number}
                      </div>
                      <div className="text-[11px] text-neutral-400 truncate max-w-xs">
                        {r.tender_title}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-neutral-800">{r.product_name}</div>
                      <div className="text-[11px] font-mono text-neutral-400">{r.sku}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-medium tabular-nums">
                      {r.quantity}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={r.status} />
                    </td>
                    <td className="px-4 py-3 text-neutral-500">
                      {r.expires_at ? String(r.expires_at).slice(0, 10) : '—'}
                    </td>
                    <td className="px-5 py-3 text-right">
                      {r.status === 'ACTIVE' ? (
                        <button
                          onClick={() => handleReleaseReserve(r.id)}
                          className="px-2.5 py-1 rounded-md border border-neutral-200 hover:bg-neutral-50 text-[11px] font-medium text-neutral-700"
                        >
                          Release
                        </button>
                      ) : (
                        <span className="text-neutral-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
                {data.reservations.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-neutral-400">
                      No stock reservations yet. Approve a Quotation to trigger a soft-reserve.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {subTab === 'reversals' && (
          <div className="divide-y divide-neutral-200">
            {data.reversals.length > 0 && (
              <div className="p-4 bg-[#FCFCFD] space-y-2">
                <div className="text-[11px] font-medium uppercase tracking-wider text-neutral-400">
                  Immutable Financial &amp; Stock Reversals ({data.reversals.length})
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {data.reversals.map((rv) => (
                    <div
                      key={rv.id}
                      className="p-3 rounded-lg border border-neutral-200 bg-white flex items-center justify-between text-xs"
                    >
                      <div>
                        <div className="font-mono font-semibold text-neutral-900">
                          {rv.reversal_number} · {rv.reversal_type}
                        </div>
                        <div className="text-[11px] text-neutral-500">
                          Against {rv.doc_number} ({rv.tender_code}) — {rv.reason}
                        </div>
                      </div>
                      <div className="font-mono font-semibold text-rose-700 tabular-nums">
                        - {formatMoney(rv.financial_credit_amount, currencySymbol)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[11px] font-medium text-neutral-400 border-b border-neutral-100 bg-[#FCFCFD]">
                    <th className="px-5 py-2.5">Movement</th>
                    <th className="px-4 py-2.5">SKU &amp; Product</th>
                    <th className="px-4 py-2.5">Ref / Tender</th>
                    <th className="px-4 py-2.5 text-right">Delta</th>
                    <th className="px-5 py-2.5">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {data.movements.map((m) => (
                    <tr key={m.id} className="hover:bg-neutral-50/70">
                      <td className="px-5 py-2.5 font-mono text-[11px] font-medium text-neutral-800">
                        {m.movement_type}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="font-mono text-neutral-500 mr-1.5">{m.sku}</span>
                        <span className="text-neutral-800">{m.product_name}</span>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-neutral-500">
                        {m.reference_code || m.doc_number || '—'}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono font-semibold tabular-nums ${
                          m.quantity_delta > 0
                            ? 'text-emerald-700'
                            : m.quantity_delta < 0
                            ? 'text-rose-600'
                            : 'text-neutral-400'
                        }`}
                      >
                        {m.quantity_delta > 0 ? `+${m.quantity_delta}` : m.quantity_delta}
                      </td>
                      <td className="px-5 py-2.5 text-neutral-500">{m.reason}</td>
                    </tr>
                  ))}
                  {data.movements.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-neutral-400">
                        No stock movements recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {subTab === 'alerts' && (
          <div className="divide-y divide-neutral-100">
            {data.alerts.map((a) => (
              <div
                key={a.id}
                className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3">
                  <AlertTriangle
                    className={`w-4 h-4 ${
                      a.severity === 'CRITICAL' ? 'text-rose-600' : 'text-amber-500'
                    }`}
                  />
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-medium text-neutral-900">
                        {a.sku}
                      </span>
                      <span className="text-xs font-medium text-neutral-900">
                        {a.product_name}
                      </span>
                      <StatusBadge status={a.severity} />
                    </div>
                    <p className="text-[11px] text-neutral-500 mt-0.5">
                      {a.alert_type} · ATP: {a.current_atp} (Min: {a.min_threshold}) · Suggested
                      reorder: <span className="font-semibold text-neutral-900">+{a.suggested_reorder_qty}</span>{' '}
                      · Channel: {a.notification_channel}
                    </p>
                  </div>
                </div>

                {a.status === 'ACTIVE' ? (
                  <button
                    onClick={() => handleAckAlert(a.id)}
                    className="px-2.5 py-1 rounded-md border border-neutral-200 hover:bg-neutral-50 text-[11px] font-medium text-neutral-700"
                  >
                    Acknowledge
                  </button>
                ) : (
                  <span className="text-[11px] text-neutral-400">Acknowledged</span>
                )}
              </div>
            ))}
            {data.alerts.length === 0 && (
              <div className="py-10 text-center text-xs text-neutral-400">
                All SKUs are above minimum operational thresholds.
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
