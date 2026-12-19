import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Download, Mail, PackageCheck, Plus, Sparkles } from 'lucide-react';
import { apiRequest, formatMoney, getToken } from '../lib/api';
import { StatusBadge } from './Badge';

export default function ProcurementView({ currencySymbol = '৳' }) {
  const [subTab, setSubTab] = useState('deficits');
  const [deficits, setDeficits] = useState({ project_deficits: [], shortages_only: [], aggregate_by_sku: [] });
  const [lists, setLists] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [products, setProducts] = useState([]);
  const [tenders, setTenders] = useState([]);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [busy, setBusy] = useState(false);

  // Manual PO creation
  const [showNewPo, setShowNewPo] = useState(false);
  const [newPo, setNewPo] = useState({
    tender_id: '',
    vendor_id: '',
    product_id: '',
    requested_qty: 1,
    unit_cost: 0,
    notes: ''
  });

  // GRN & Landed Cost Drawer
  const [grnPo, setGrnPo] = useState(null);
  const [grnForm, setGrnForm] = useState({
    vendor_id: '',
    invoice_number: '',
    allocation_method: 'BY_VALUE',
    freight_cost: 0,
    customs_cost: 0,
    insurance_cost: 0,
    handling_cost: 0,
    items: []
  });

  // Email preview modal
  const [emailPreviewPo, setEmailPreviewPo] = useState(null);

  const loadAll = async () => {
    try {
      const [defRes, listRes, vRes, pRes, tRes] = await Promise.all([
        apiRequest('/procurement/deficits'),
        apiRequest('/procurement/lists'),
        apiRequest('/finance/vendors'),
        apiRequest('/products'),
        apiRequest('/tenders')
      ]);
      setDeficits(defRes);
      setLists(listRes.procurement_lists || []);
      setVendors(vRes.vendors || []);
      setProducts(pRes.products || []);
      setTenders(tRes.tenders || []);
      if (!newPo.product_id && pRes.products?.length) {
        setNewPo((f) => ({
          ...f,
          product_id: String(pRes.products[0].id),
          unit_cost: Number(pRes.products[0].wac_cost || pRes.products[0].cost_price || 0)
        }));
      }
      if (!newPo.vendor_id && vRes.vendors?.length) {
        setNewPo((f) => ({ ...f, vendor_id: String(vRes.vendors[0].id) }));
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    if (!grnPo && !emailPreviewPo) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setGrnPo(null);
        setEmailPreviewPo(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [grnPo, emailPreviewPo]);

  const summary = useMemo(() => {
    const totalShortageQty = deficits.shortages_only.reduce((s, d) => s + Number(d.shortage_qty || 0), 0);
    const openPos = lists.filter((l) => ['PENDING', 'ORDERED', 'PARTIALLY_RECEIVED'].includes(l.status)).length;
    const totalLanded = lists.reduce((s, l) => s + Number(l.landed_total || 0), 0);
    return {
      demandRows: deficits.project_deficits.length,
      shortageSkus: deficits.shortages_only.length,
      totalShortageQty,
      openPos,
      totalLanded
    };
  }, [deficits, lists]);

  const handleGenerateFromDeficit = async (tenderId = null) => {
    if (busy) return;
    setBusy(true);
    setFeedback({ type: '', text: '' });
    try {
      const res = await apiRequest('/procurement/lists/generate-from-deficit', {
        method: 'POST',
        body: JSON.stringify({
          tender_id: tenderId,
          vendor_id: vendors[0]?.id || null
        })
      });
      setFeedback({
        type: 'success',
        text: `Generated buying list ${res.procurement.po_number} from detected material deficits.`
      });
      setSubTab('lists');
      loadAll();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateManualPo = async (e) => {
    e.preventDefault();
    setFeedback({ type: '', text: '' });
    try {
      const res = await apiRequest('/procurement/lists', {
        method: 'POST',
        body: JSON.stringify({
          tender_id: newPo.tender_id ? Number(newPo.tender_id) : null,
          vendor_id: newPo.vendor_id ? Number(newPo.vendor_id) : null,
          notes: newPo.notes,
          items: [
            {
              product_id: Number(newPo.product_id),
              requested_qty: Number(newPo.requested_qty),
              unit_cost: Number(newPo.unit_cost)
            }
          ]
        })
      });
      setShowNewPo(false);
      setSubTab('lists');
      setFeedback({ type: 'success', text: `Created procurement list ${res.procurement.po_number}.` });
      loadAll();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const handleTransitionPo = async (poId, nextStatus) => {
    setFeedback({ type: '', text: '' });
    try {
      await apiRequest(`/procurement/lists/${poId}/transition`, {
        method: 'POST',
        body: JSON.stringify({ next_status: nextStatus })
      });
      loadAll();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const openGrnDrawer = (po) => {
    setGrnPo(po);
    setGrnForm({
      vendor_id: po.vendor_id ? String(po.vendor_id) : String(vendors[0]?.id || ''),
      invoice_number: `INV-${po.po_number}`,
      allocation_method: po.allocation_method || 'BY_VALUE',
      freight_cost: 0,
      customs_cost: 0,
      insurance_cost: 0,
      handling_cost: 0,
      items: (po.items || []).map((it) => ({
        product_id: it.product_id,
        sku: it.sku,
        product_name: it.product_name,
        remaining: Math.max(0, Number(it.requested_qty) - Number(it.received_qty)),
        received_qty: Math.max(0, Number(it.requested_qty) - Number(it.received_qty)),
        unit_cost: Number(it.unit_cost),
        serialsText: ''
      }))
    });
  };

  const handleSubmitGrn = async (e) => {
    e.preventDefault();
    const hasQty = grnForm.items.some((it) => Number(it.received_qty) > 0);
    if (!hasQty) {
      setFeedback({ type: 'error', text: 'Enter a received quantity greater than 0 for at least one line.' });
      return;
    }
    setFeedback({ type: '', text: '' });
    try {
      const res = await apiRequest(`/procurement/lists/${grnPo.id}/receive`, {
        method: 'POST',
        body: JSON.stringify({
          vendor_id: grnForm.vendor_id ? Number(grnForm.vendor_id) : null,
          invoice_number: grnForm.invoice_number,
          allocation_method: grnForm.allocation_method,
          freight_cost: Number(grnForm.freight_cost || 0),
          customs_cost: Number(grnForm.customs_cost || 0),
          insurance_cost: Number(grnForm.insurance_cost || 0),
          handling_cost: Number(grnForm.handling_cost || 0),
          items: grnForm.items.map((it) => ({
            product_id: it.product_id,
            received_qty: Number(it.received_qty),
            unit_cost: Number(it.unit_cost),
            serial_numbers: (it.serialsText || '')
              .split(/[\n,]+/)
              .map((s) => s.trim())
              .filter(Boolean)
          }))
        })
      });
      setGrnPo(null);
      setFeedback({
        type: 'success',
        text: `Posted ${res.grn.grn_number} — inventory, landed cost, WAC & vendor payable synced.`
      });
      loadAll();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const handleExportCsv = async (poId, poNumber) => {
    setFeedback({ type: '', text: '' });
    try {
      const token = getToken();
      const res = await fetch(`/api/procurement/lists/${poId}/export-csv`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `CSV export failed (${res.status})`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${poNumber}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-neutral-900">
            Procurement, Deficit &amp; Landed Cost
          </h1>
          <p className="text-xs text-neutral-500 mt-0.5">
            Shortage detection against open quotations, buying list lifecycle, GRN sync &amp; WAC
          </p>
        </div>

        <div className="flex items-center gap-2">
          {deficits.shortages_only.length > 0 && (
            <button
              disabled={busy}
              onClick={() => handleGenerateFromDeficit(null)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 disabled:opacity-50 text-xs font-medium text-neutral-800"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-500" /> Auto-Generate Buying List
            </button>
          )}
          <button
            onClick={() => setShowNewPo(!showNewPo)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-medium"
          >
            <Plus className="w-3.5 h-3.5" /> New Buying List
          </button>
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

      {showNewPo && (
        <form
          onSubmit={handleCreateManualPo}
          className="p-4 rounded-xl bg-white border border-neutral-200 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
        >
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">
              Tender Project (optional)
            </label>
            <select
              value={newPo.tender_id}
              onChange={(e) => setNewPo({ ...newPo, tender_id: e.target.value })}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
            >
              <option value="">General Stock Restock</option>
              {tenders.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.tender_code} — {t.title.slice(0, 30)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Vendor</label>
            <select
              value={newPo.vendor_id}
              onChange={(e) => setNewPo({ ...newPo, vendor_id: e.target.value })}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
            >
              <option value="">Unassigned</option>
              {vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Product</label>
            <select
              value={newPo.product_id}
              onChange={(e) => {
                const p = products.find((x) => String(x.id) === e.target.value);
                setNewPo({
                  ...newPo,
                  product_id: e.target.value,
                  unit_cost: p ? Number(p.wac_cost || p.cost_price || 0) : 0
                });
              }}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.sku} — {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Qty</label>
            <input
              type="number"
              min="1"
              value={newPo.requested_qty}
              onChange={(e) => setNewPo({ ...newPo, requested_qty: e.target.value })}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-neutral-200"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">
              Unit Cost ({currencySymbol})
            </label>
            <input
              type="number"
              min="0"
              step="any"
              value={newPo.unit_cost}
              onChange={(e) => setNewPo({ ...newPo, unit_cost: e.target.value })}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-neutral-200"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-1.5 rounded-lg bg-neutral-900 text-white text-xs font-medium"
          >
            Create PO
          </button>
        </form>
      )}

      {/* Segmented Summary Strip + Tabs */}
      <div className="bg-white rounded-xl border border-neutral-200/90 overflow-hidden">
        <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-neutral-200/80 border-b border-neutral-200/80 bg-[#FCFCFD]">
          <div className="p-4">
            <div className="text-[11px] text-neutral-500">Quote demand lines</div>
            <div className="text-base font-semibold text-neutral-900 mt-1 tabular-nums">
              {summary.demandRows} lines
            </div>
          </div>
          <div className="p-4">
            <div className="text-[11px] text-neutral-500">Material shortages</div>
            <div className="text-base font-semibold text-rose-700 mt-1 tabular-nums">
              {summary.shortageSkus} SKUs ({summary.totalShortageQty} units)
            </div>
          </div>
          <div className="p-4">
            <div className="text-[11px] text-neutral-500">Open POs</div>
            <div className="text-base font-semibold text-neutral-900 mt-1 tabular-nums">
              {summary.openPos} active
            </div>
          </div>
          <div className="p-4">
            <div className="text-[11px] text-neutral-500">Total landed PO value</div>
            <div className="text-base font-semibold text-neutral-900 mt-1 tabular-nums">
              {formatMoney(summary.totalLanded, currencySymbol)}
            </div>
          </div>
        </div>

        <div className="px-5 pt-3 flex items-center gap-6 border-b border-neutral-200/80">
          {[
            { id: 'deficits', label: `Deficit Detection (${deficits.project_deficits.length})` },
            { id: 'lists', label: `Procurement Lists & GRN (${lists.length})` }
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

        {subTab === 'deficits' && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[11px] font-medium text-neutral-400 border-b border-neutral-100 bg-[#FCFCFD]">
                  <th className="px-5 py-2.5">Tender &amp; Quote</th>
                  <th className="px-4 py-2.5">SKU &amp; Product</th>
                  <th className="px-4 py-2.5 text-right">Physical</th>
                  <th className="px-4 py-2.5 text-right">Reserved</th>
                  <th className="px-4 py-2.5 text-right">In-Transit</th>
                  <th className="px-4 py-2.5 text-right">Demand</th>
                  <th className="px-4 py-2.5 text-right">Shortage</th>
                  <th className="px-5 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {deficits.project_deficits.map((d, idx) => (
                  <tr key={`${d.document_id}-${d.product_id}-${idx}`} className="hover:bg-neutral-50/70">
                    <td className="px-5 py-3">
                      <div className="font-mono font-medium text-neutral-900">
                        {d.tender_code} · {d.doc_number}
                      </div>
                      <div className="text-[11px] text-neutral-400">{d.client_name}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-neutral-900">{d.product_name}</div>
                      <div className="text-[11px] font-mono text-neutral-400">{d.sku}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {d.physical_stock}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-amber-700">
                      {d.reserved_stock}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-sky-700">
                      {d.in_transit_qty}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-medium tabular-nums">
                      {d.demanded_qty}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                      {d.shortage_qty > 0 ? (
                        <span className="px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700">
                          -{d.shortage_qty} {d.unit}
                        </span>
                      ) : (
                        <span className="text-emerald-700">Covered</span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right">
                      {d.shortage_qty > 0 ? (
                        <button
                          disabled={busy}
                          onClick={() => handleGenerateFromDeficit(d.tender_id)}
                          className="px-2.5 py-1 rounded-md border border-neutral-200 hover:bg-neutral-50 disabled:opacity-50 text-[11px] font-medium text-neutral-800"
                        >
                          Buy for Tender
                        </button>
                      ) : (
                        <span className="text-neutral-300">—</span>
                      )}
                    </td>
                  </tr>
                ))}
                {deficits.project_deficits.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-neutral-400">
                      No open quotation demand requiring deficit evaluation.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {subTab === 'lists' && (
          <div className="divide-y divide-neutral-100">
            {lists.map((po) => (
              <div key={po.id} className="p-5 space-y-3 hover:bg-neutral-50/40">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-semibold text-sm text-neutral-900">
                        {po.po_number}
                      </span>
                      <StatusBadge status={po.status} />
                      {po.tender_code && (
                        <span className="text-[11px] font-mono text-neutral-500">
                          · {po.tender_code}
                        </span>
                      )}
                      {po.vendor_name && (
                        <span className="text-xs text-neutral-600">· {po.vendor_name}</span>
                      )}
                    </div>
                    <p className="text-[11px] text-neutral-400 mt-0.5">
                      {po.notes || 'Procurement order'} · Goods: {formatMoney(po.subtotal, currencySymbol)} ·
                      Landed Total: <span className="font-semibold text-neutral-800">{formatMoney(po.landed_total, currencySymbol)}</span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {po.allowed_next_states
                      .filter((st) => st === 'ORDERED' || st === 'CLOSED')
                      .map((st) => (
                        <button
                          key={st}
                          onClick={() => handleTransitionPo(po.id, st)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-neutral-200 hover:bg-neutral-50 text-[11px] font-medium text-neutral-700"
                        >
                          <ArrowRight className="w-3 h-3" /> {st}
                        </button>
                      ))}
                    {['ORDERED', 'PARTIALLY_RECEIVED'].includes(po.status) && (
                      <button
                        onClick={() => openGrnDrawer(po)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-neutral-900 hover:bg-neutral-800 text-white text-[11px] font-medium"
                      >
                        <PackageCheck className="w-3 h-3" /> Receive GRN &amp; Landed Cost
                      </button>
                    )}
                    <button
                      onClick={() => handleExportCsv(po.id, po.po_number)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-neutral-200 hover:bg-neutral-50 text-[11px] text-neutral-700"
                    >
                      <Download className="w-3 h-3" /> CSV
                    </button>
                    <button
                      onClick={() => setEmailPreviewPo(po)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-neutral-200 hover:bg-neutral-50 text-[11px] text-neutral-700"
                    >
                      <Mail className="w-3 h-3" /> Email
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto border border-neutral-100 rounded-lg bg-[#FCFCFD]">
                  <table className="w-full text-[11px]">
                    <thead>
                      <tr className="text-left text-neutral-400 border-b border-neutral-100">
                        <th className="px-3 py-1.5">SKU</th>
                        <th className="px-3 py-1.5">Item</th>
                        <th className="px-3 py-1.5 text-right">Requested</th>
                        <th className="px-3 py-1.5 text-right">Received</th>
                        <th className="px-3 py-1.5 text-right">Base Cost</th>
                        <th className="px-3 py-1.5 text-right">Allocated Landed</th>
                        <th className="px-3 py-1.5 text-right">Landed Unit Cost</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100">
                      {po.items.map((it) => (
                        <tr key={it.id}>
                          <td className="px-3 py-1.5 font-mono text-neutral-500">{it.sku}</td>
                          <td className="px-3 py-1.5 font-medium text-neutral-800">{it.product_name}</td>
                          <td className="px-3 py-1.5 text-right font-mono">{it.requested_qty}</td>
                          <td className="px-3 py-1.5 text-right font-mono text-emerald-700">
                            {it.received_qty}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono">
                            {Number(it.unit_cost).toFixed(2)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono text-neutral-500">
                            +{Number(it.allocated_landed_cost).toFixed(2)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono font-semibold text-neutral-900">
                            {Number(it.landed_unit_cost).toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
            {lists.length === 0 && (
              <div className="py-12 text-center text-xs text-neutral-400">
                No procurement lists yet. Generate one from deficits or create a manual PO.
              </div>
            )}
          </div>
        )}
      </div>

      {/* GRN & Landed Cost Modal */}
      {grnPo && (
        <div
          className="fixed inset-0 z-50 bg-neutral-950/30 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setGrnPo(null)}
        >
          <form
            onSubmit={handleSubmitGrn}
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full max-w-3xl rounded-2xl border border-neutral-200 shadow-xl overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-neutral-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-neutral-900">
                  Receive GRN &amp; Allocate Landed Costs — {grnPo.po_number}
                </h3>
                <p className="text-[11px] text-neutral-500">
                  Auto-syncs inventory, recalculates Weighted Average Cost (WAC), and posts Vendor Invoice
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGrnPo(null)}
                className="text-xs text-neutral-400 hover:text-neutral-900"
              >
                Close
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-neutral-500 mb-1">Vendor</label>
                  <select
                    value={grnForm.vendor_id}
                    onChange={(e) => setGrnForm({ ...grnForm, vendor_id: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
                  >
                    <option value="">None</option>
                    {vendors.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-neutral-500 mb-1">
                    Vendor Invoice #
                  </label>
                  <input
                    value={grnForm.invoice_number}
                    onChange={(e) => setGrnForm({ ...grnForm, invoice_number: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-neutral-200"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-neutral-500 mb-1">
                    Allocation Method
                  </label>
                  <select
                    value={grnForm.allocation_method}
                    onChange={(e) => setGrnForm({ ...grnForm, allocation_method: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
                  >
                    <option value="BY_VALUE">Proportional by Line Value</option>
                    <option value="BY_QTY">Proportional by Quantity</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-[#FCFCFD] p-3 rounded-xl border border-neutral-200">
                {[
                  { k: 'freight_cost', label: 'Freight' },
                  { k: 'customs_cost', label: 'Customs / Duty' },
                  { k: 'insurance_cost', label: 'Insurance' },
                  { k: 'handling_cost', label: 'Handling' }
                ].map((f) => (
                  <div key={f.k}>
                    <label className="block text-[10px] text-neutral-500 mb-1">{f.label}</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={grnForm[f.k]}
                      onChange={(e) => setGrnForm({ ...grnForm, [f.k]: e.target.value })}
                      className="w-full px-2.5 py-1 text-xs rounded-md border border-neutral-200 bg-white tabular-nums"
                    />
                  </div>
                ))}
              </div>

              <div className="space-y-2.5">
                {grnForm.items.map((it, idx) => (
                  <div key={it.product_id} className="p-3 rounded-xl border border-neutral-200 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-neutral-900">
                        {it.sku} — {it.product_name}
                      </span>
                      <span className="text-neutral-400">Remaining: {it.remaining}</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[10px] text-neutral-400">Receive Qty</label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={it.received_qty}
                          onChange={(e) => {
                            const next = [...grnForm.items];
                            next[idx] = { ...next[idx], received_qty: e.target.value };
                            setGrnForm({ ...grnForm, items: next });
                          }}
                          className="w-full px-2 py-1 text-xs rounded-md border border-neutral-200"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-neutral-400">Unit Cost</label>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={it.unit_cost}
                          onChange={(e) => {
                            const next = [...grnForm.items];
                            next[idx] = { ...next[idx], unit_cost: e.target.value };
                            setGrnForm({ ...grnForm, items: next });
                          }}
                          className="w-full px-2 py-1 text-xs rounded-md border border-neutral-200"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-neutral-400">Serials (optional)</label>
                        <input
                          value={it.serialsText}
                          onChange={(e) => {
                            const next = [...grnForm.items];
                            next[idx] = { ...next[idx], serialsText: e.target.value };
                            setGrnForm({ ...grnForm, items: next });
                          }}
                          placeholder="SN-1, SN-2"
                          className="w-full px-2 py-1 text-xs font-mono rounded-md border border-neutral-200"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="px-6 py-3.5 border-t border-neutral-200 bg-[#FCFCFD] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setGrnPo(null)}
                className="px-3.5 py-1.5 rounded-lg border border-neutral-200 text-xs font-medium text-neutral-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-medium"
              >
                Post GRN &amp; Recalculate WAC
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Email Draft Preview Modal */}
      {emailPreviewPo && (
        <div
          className="fixed inset-0 z-50 bg-neutral-950/30 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setEmailPreviewPo(null)}
        >
          <div
            className="bg-white w-full max-w-lg rounded-2xl border border-neutral-200 p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-neutral-900">
                Purchase Order Email Dispatch — {emailPreviewPo.po_number}
              </h3>
              <button
                onClick={() => setEmailPreviewPo(null)}
                className="text-xs text-neutral-400 hover:text-neutral-900"
              >
                Close
              </button>
            </div>
            <pre className="p-4 rounded-xl bg-[#FAFAFA] border border-neutral-200 text-[11px] font-mono text-neutral-700 whitespace-pre-wrap">
{`Subject: Purchase Order ${emailPreviewPo.po_number} ${emailPreviewPo.tender_code ? `(${emailPreviewPo.tender_code})` : ''}
To: ${emailPreviewPo.vendor_name || 'Wholesale Supplier'}

Please confirm availability and dispatch schedule for:
${emailPreviewPo.items.map((i) => `- ${i.sku} | ${i.product_name} | Qty: ${i.requested_qty} @ ${i.unit_cost}`).join('\n')}

Estimated Goods Subtotal: ${formatMoney(emailPreviewPo.subtotal, currencySymbol)}`}
            </pre>
            <div className="flex justify-end gap-2">
              <a
                href={`mailto:${encodeURIComponent(
                  vendors.find((v) => v.id === emailPreviewPo.vendor_id)?.email || ''
                )}?subject=${encodeURIComponent(
                  `Purchase Order ${emailPreviewPo.po_number}${
                    emailPreviewPo.tender_code ? ` (${emailPreviewPo.tender_code})` : ''
                  }`
                )}&body=${encodeURIComponent(
                  `Please confirm availability and dispatch schedule for:\n${emailPreviewPo.items
                    .map((i) => `- ${i.sku} | ${i.product_name} | Qty: ${i.requested_qty} @ ${i.unit_cost}`)
                    .join('\n')}\n\nEstimated Goods Subtotal: ${formatMoney(
                    emailPreviewPo.subtotal,
                    currencySymbol
                  )}`
                )}`}
                className="px-4 py-1.5 rounded-lg bg-neutral-900 text-white text-xs font-medium"
              >
                Open Mail Client
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
