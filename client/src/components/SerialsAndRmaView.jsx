import React, { useEffect, useState } from 'react';
import { Barcode, Plus, QrCode, Search, ShieldAlert } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { StatusBadge } from './Badge';

export default function SerialsAndRmaView({ initialSubTab = 'serials' }) {
  const [subTab, setSubTab] = useState(initialSubTab);
  const [serials, setSerials] = useState([]);
  const [rmaCases, setRmaCases] = useState([]);
  const [products, setProducts] = useState([]);
  const [selectedSerial, setSelectedSerial] = useState(null);
  const [serialEvents, setSerialEvents] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  // Fast Barcode/QR Scan Bar
  const [scanInput, setScanInput] = useState('');
  const [scanNextState, setScanNextState] = useState('DISPATCHED');
  const [scanNote, setScanNote] = useState('');

  // New Quarantine / RMA Form
  const [showRmaForm, setShowRmaForm] = useState(false);
  const [rmaForm, setRmaForm] = useState({
    product_id: '',
    serial_number: '',
    quantity: 1,
    reason_code: 'DOA',
    vendor_name: '',
    evidence_url: '',
    evidence_note: ''
  });

  const loadMeta = async () => {
    try {
      const [rRes, pRes] = await Promise.all([
        apiRequest('/inventory/rma'),
        apiRequest('/products')
      ]);
      setRmaCases(rRes.rma_cases || []);
      setProducts(pRes.products || []);
      if (!rmaForm.product_id && pRes.products?.length) {
        setRmaForm((f) => ({ ...f, product_id: String(pRes.products[0].id) }));
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const loadSerials = async () => {
    try {
      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      if (statusFilter) qs.set('status', statusFilter);
      const sRes = await apiRequest(`/inventory/serials?${qs.toString()}`);
      setSerials(sRes.serials || []);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const loadAll = async () => {
    await Promise.all([loadSerials(), loadMeta()]);
  };

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    loadMeta();
  }, []);

  useEffect(() => {
    loadSerials();
  }, [search, statusFilter]);

  const inspectSerial = async (id) => {
    try {
      const res = await apiRequest(`/inventory/serials/${id}`);
      setSelectedSerial(res.serial);
      setSerialEvents(res.events || []);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const handleScanSubmit = async (e) => {
    e.preventDefault();
    setFeedback({ type: '', text: '' });
    try {
      const res = await apiRequest('/inventory/serials/scan', {
        method: 'POST',
        body: JSON.stringify({
          serial_number: scanInput.trim(),
          next_status: scanNextState,
          notes: scanNote
        })
      });
      setFeedback({
        type: 'success',
        text: `Scanned ${res.serial.serial_number} → ${res.serial.status} (${res.serial.location_zone})`
      });
      setScanInput('');
      setScanNote('');
      await loadAll();
      inspectSerial(res.serial.id);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const handleCreateRma = async (e) => {
    e.preventDefault();
    setFeedback({ type: '', text: '' });
    try {
      const res = await apiRequest('/inventory/rma', {
        method: 'POST',
        body: JSON.stringify({
          ...rmaForm,
          product_id: Number(rmaForm.product_id),
          quantity: Number(rmaForm.quantity)
        })
      });
      setShowRmaForm(false);
      setRmaForm((f) => ({
        ...f,
        serial_number: '',
        quantity: 1,
        vendor_name: '',
        evidence_url: '',
        evidence_note: ''
      }));
      setFeedback({
        type: 'success',
        text: `Quarantined defective stock under ${res.rma.rma_number} (excluded from sellable stock).`
      });
      loadAll();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  const handleResolveRma = async (id, resolutionType) => {
    if (
      resolutionType === 'WRITE_OFF' &&
      !window.confirm('Write off this quarantined unit permanently? This cannot be undone.')
    ) {
      return;
    }
    setFeedback({ type: '', text: '' });
    try {
      await apiRequest(`/inventory/rma/${id}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ resolution_type: resolutionType })
      });
      setFeedback({ type: 'success', text: `RMA resolved via ${resolutionType}.` });
      await loadAll();
      if (selectedSerial) {
        inspectSerial(selectedSerial.id);
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-neutral-900">
            Serial Lifecycle &amp; Defective RMA
          </h1>
          <p className="text-xs text-neutral-500 mt-0.5">
            Barcode/QR warehouse scanner, per-unit traceability, and isolated defective quarantine
          </p>
        </div>

        <button
          onClick={() => {
            setSubTab('rma');
            setShowRmaForm(!showRmaForm);
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-medium"
        >
          <Plus className="w-3.5 h-3.5" /> Isolate Defective
        </button>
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

      {/* Barcode / QR Scanner Strip */}
      <form
        onSubmit={handleScanSubmit}
        className="bg-white rounded-xl border border-neutral-200/90 p-4 flex flex-wrap items-center gap-3"
      >
        <div className="flex items-center gap-2 text-xs font-medium text-neutral-700">
          <QrCode className="w-4 h-4 text-neutral-500" />
          Warehouse Scan
        </div>
        <div className="relative flex-1 min-w-[200px]">
          <Barcode className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            required
            value={scanInput}
            onChange={(e) => setScanInput(e.target.value)}
            placeholder="Scan or type serial / barcode (e.g. FOC2841X90C)..."
            className="w-full pl-8 pr-3 py-1.5 text-xs font-mono rounded-lg border border-neutral-200 bg-[#FAFAFA] focus:bg-white"
          />
        </div>
        <select
          value={scanNextState}
          onChange={(e) => setScanNextState(e.target.value)}
          className="px-3 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
        >
          {(selectedSerial &&
          scanInput.trim().toLowerCase() === selectedSerial.serial_number.toLowerCase() &&
          selectedSerial.allowed_next_states?.length
            ? selectedSerial.allowed_next_states
            : ['RECEIVED', 'RESERVED', 'ALLOCATED', 'DISPATCHED', 'INSTALLED', 'RETURNED', 'DEFECTIVE']
          ).map((s) => (
            <option key={s} value={s}>
              Move → {s}
            </option>
          ))}
        </select>
        <input
          value={scanNote}
          onChange={(e) => setScanNote(e.target.value)}
          placeholder="Scan note (optional)"
          className="px-3 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white w-44"
        />
        <button
          type="submit"
          className="px-3.5 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-medium"
        >
          Apply Scan
        </button>
      </form>

      {showRmaForm && (
        <form
          onSubmit={handleCreateRma}
          className="p-4 rounded-xl bg-white border border-neutral-200 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
        >
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Product</label>
            <select
              value={rmaForm.product_id}
              onChange={(e) => setRmaForm({ ...rmaForm, product_id: e.target.value })}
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
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">
              Serial Number (optional)
            </label>
            <input
              value={rmaForm.serial_number}
              onChange={(e) => setRmaForm({ ...rmaForm, serial_number: e.target.value })}
              placeholder="e.g. DL750XS-88201"
              className="w-full px-3 py-1.5 text-xs font-mono rounded-lg border border-neutral-200"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-medium text-neutral-500 mb-1">Reason</label>
              <select
                value={rmaForm.reason_code}
                onChange={(e) => setRmaForm({ ...rmaForm, reason_code: e.target.value })}
                className="w-full px-2 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
              >
                {['DOA', 'TRANSIT_DAMAGE', 'FIELD_FAILURE', 'WARRANTY_CLAIM', 'OTHER'].map((rc) => (
                  <option key={rc} value={rc}>
                    {rc}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-neutral-500 mb-1">Qty</label>
              <input
                type="number"
                min="1"
                value={rmaForm.quantity}
                onChange={(e) => setRmaForm({ ...rmaForm, quantity: e.target.value })}
                className="w-full px-2 py-1.5 text-xs rounded-lg border border-neutral-200"
              />
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">OEM / Vendor</label>
            <input
              value={rmaForm.vendor_name}
              onChange={(e) => setRmaForm({ ...rmaForm, vendor_name: e.target.value })}
              placeholder="OEM / Vendor Name"
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-neutral-200"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Photo URL (optional)</label>
            <input
              value={rmaForm.evidence_url}
              onChange={(e) => setRmaForm({ ...rmaForm, evidence_url: e.target.value })}
              placeholder="https://..."
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-neutral-200"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Inspection note</label>
            <div className="flex gap-2">
              <input
                value={rmaForm.evidence_note}
                onChange={(e) => setRmaForm({ ...rmaForm, evidence_note: e.target.value })}
                placeholder="Damage / inspection note"
                className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-neutral-200"
              />
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium shrink-0"
              >
                Quarantine
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Main Card with Underline Tabs */}
      <div className="bg-white rounded-xl border border-neutral-200/90 overflow-hidden">
        <div className="px-5 pt-3 flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200/80">
          <div className="flex items-center gap-6">
            <button
              onClick={() => setSubTab('serials')}
              className={`pb-3 text-xs font-medium border-b-2 -mb-px transition ${
                subTab === 'serials'
                  ? 'border-neutral-900 text-neutral-900'
                  : 'border-transparent text-neutral-500 hover:text-neutral-800'
              }`}
            >
              Serial Registry ({serials.length})
            </button>
            <button
              onClick={() => setSubTab('rma')}
              className={`pb-3 text-xs font-medium border-b-2 -mb-px transition ${
                subTab === 'rma'
                  ? 'border-neutral-900 text-neutral-900'
                  : 'border-transparent text-neutral-500 hover:text-neutral-800'
              }`}
            >
              Defective Quarantine &amp; RMA ({rmaCases.length})
            </button>
          </div>

          {subTab === 'serials' && (
            <div className="flex items-center gap-2 pb-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search serial or SKU..."
                  className="pl-7 pr-2.5 py-1 text-xs rounded-lg border border-neutral-200 bg-[#FAFAFA] w-44"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-2 py-1 text-xs rounded-lg border border-neutral-200 bg-white"
              >
                <option value="">All stages</option>
                {[
                  'RECEIVED',
                  'RESERVED',
                  'ALLOCATED',
                  'DISPATCHED',
                  'INSTALLED',
                  'RETURNED',
                  'DEFECTIVE',
                  'WRITTEN_OFF'
                ].map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {subTab === 'serials' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-neutral-200/80">
            <div className="lg:col-span-8 overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[11px] font-medium text-neutral-400 border-b border-neutral-100 bg-[#FCFCFD]">
                    <th className="px-5 py-2.5">Serial #</th>
                    <th className="px-4 py-2.5">Product</th>
                    <th className="px-4 py-2.5">Lifecycle</th>
                    <th className="px-4 py-2.5">Zone</th>
                    <th className="px-5 py-2.5">Tender / Doc</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {serials.map((s) => (
                    <tr
                      key={s.id}
                      onClick={() => inspectSerial(s.id)}
                      className={`cursor-pointer transition ${
                        selectedSerial?.id === s.id ? 'bg-neutral-50' : 'hover:bg-neutral-50/60'
                      }`}
                    >
                      <td className="px-5 py-3 font-mono font-medium text-neutral-900">
                        {s.serial_number}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-neutral-800">{s.product_name}</div>
                        <div className="text-[11px] font-mono text-neutral-400">{s.sku}</div>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={s.status} />
                      </td>
                      <td className="px-4 py-3 text-[11px] font-mono text-neutral-500">
                        {s.location_zone}
                      </td>
                      <td className="px-5 py-3 text-[11px] font-mono text-neutral-500">
                        {s.tender_code ? `${s.tender_code} · ${s.doc_number || ''}` : '—'}
                      </td>
                    </tr>
                  ))}
                  {serials.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-neutral-400">
                        No serial records match the current filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Right: Serial Lifecycle Timeline */}
            <div className="lg:col-span-4 p-4 bg-[#FCFCFD]">
              {selectedSerial ? (
                <div className="space-y-3">
                  <div className="pb-2.5 border-b border-neutral-200">
                    <div className="font-mono font-semibold text-sm text-neutral-900">
                      {selectedSerial.serial_number}
                    </div>
                    <div className="text-xs text-neutral-500">{selectedSerial.product_name}</div>
                    <div className="mt-1.5 flex items-center gap-2">
                      <StatusBadge status={selectedSerial.status} />
                      <span className="text-[11px] font-mono text-neutral-400">
                        {selectedSerial.location_zone}
                      </span>
                    </div>
                  </div>
                  <div className="text-[11px] font-medium uppercase tracking-wider text-neutral-400">
                    Scan &amp; Custody Timeline
                  </div>
                  <div className="space-y-2.5">
                    {serialEvents.map((ev) => (
                      <div key={ev.id} className="pl-3 border-l border-neutral-300 text-xs">
                        <div className="font-medium text-neutral-900">
                          {ev.from_status ? `${ev.from_status} → ` : ''}
                          {ev.to_status}
                        </div>
                        <div className="text-[11px] text-neutral-500">{ev.notes}</div>
                        <div className="text-[10px] text-neutral-400 mt-0.5">
                          {new Date(ev.created_at).toLocaleString()} · {ev.scanned_by_name || 'System'}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="py-16 text-center text-xs text-neutral-400">
                  Click any serial row to inspect its lifecycle timeline.
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="divide-y divide-neutral-100">
            {rmaCases.map((r) => (
              <div
                key={r.id}
                className="px-5 py-4 flex flex-wrap items-center justify-between gap-4 hover:bg-neutral-50/50"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <ShieldAlert className="w-3.5 h-3.5 text-rose-600" />
                    <span className="font-mono font-semibold text-xs text-neutral-900">
                      {r.rma_number}
                    </span>
                    <StatusBadge status={r.status} />
                    <span className="px-1.5 py-0.5 rounded bg-neutral-100 text-neutral-700 font-mono text-[10px]">
                      {r.reason_code}
                    </span>
                  </div>
                  <div className="text-xs font-medium text-neutral-800">
                    {r.product_name} ({r.sku}) · Qty: {r.quantity}
                    {r.serial_number ? ` · Serial: ${r.serial_number}` : ''}
                  </div>
                  <div className="text-[11px] text-neutral-500">
                    {r.evidence_note || 'No inspection notes'}
                    {r.vendor_name ? ` · Vendor: ${r.vendor_name}` : ''}
                    {r.evidence_url && (
                      <>
                        {' · '}
                        <a
                          href={r.evidence_url}
                          target="_blank"
                          rel="noreferrer"
                          className="underline text-neutral-700"
                        >
                          Photo Evidence
                        </a>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  {['QUARANTINED', 'IN_RMA'].includes(r.status) ? (
                    <>
                      <button
                        onClick={() => handleResolveRma(r.id, 'REPAIR')}
                        className="px-2.5 py-1 rounded-md border border-emerald-200 text-emerald-700 hover:bg-emerald-50 text-[11px] font-medium"
                      >
                        Repair &amp; Restock
                      </button>
                      <button
                        onClick={() => handleResolveRma(r.id, 'VENDOR_RETURN')}
                        className="px-2.5 py-1 rounded-md border border-neutral-200 text-neutral-700 hover:bg-neutral-50 text-[11px] font-medium"
                      >
                        Vendor Return
                      </button>
                      <button
                        onClick={() => handleResolveRma(r.id, 'WRITE_OFF')}
                        className="px-2.5 py-1 rounded-md border border-rose-200 text-rose-700 hover:bg-rose-50 text-[11px] font-medium"
                      >
                        Write Off
                      </button>
                    </>
                  ) : (
                    <span className="text-[11px] text-neutral-400">
                      Resolved ({r.resolution_type})
                    </span>
                  )}
                </div>
              </div>
            ))}
            {rmaCases.length === 0 && (
              <div className="py-12 text-center text-xs text-neutral-400">
                No defective units in quarantine.
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
