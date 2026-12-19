import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRightCircle,
  Download,
  Printer,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  X
} from 'lucide-react';
import { apiRequest, formatMoney, getDocumentPdfUrl } from '../lib/api';
import { DocTypeBadge, StatusBadge } from './Badge';

const STATE_ORDER = ['DRAFT', 'SENT', 'APPROVED', 'FINALIZED'];

export default function DocumentPreviewModal({
  documentId,
  currencySymbol = '৳',
  onClose,
  onUpdated,
  onEditInPos
}) {
  const [doc, setDoc] = useState(null);
  const [qrUrl, setQrUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState('preview');
  const [includeManifest, setIncludeManifest] = useState(true);
  const [hidePrices, setHidePrices] = useState(false);
  const [selectedVersion, setSelectedVersion] = useState(null);
  const [transitionReason, setTransitionReason] = useState('');
  const [reversalMsg, setReversalMsg] = useState('');
  const printFrameRef = useRef(null);

  const loadDoc = async (isCancelled = () => false) => {
    setLoading(true);
    setError('');
    setReversalMsg('');
    try {
      const [docRes, qrRes] = await Promise.all([
        apiRequest(`/documents/${documentId}`),
        apiRequest(`/documents/${documentId}/qr`)
      ]);
      if (isCancelled()) return;
      setDoc(docRes.document);
      setHidePrices(Boolean(docRes.document.hide_prices_on_print));
      setQrUrl(qrRes.qrDataUrl);
      setSelectedVersion(docRes.document.versions?.[0] || null);
    } catch (err) {
      if (isCancelled()) return;
      setError(err.message);
    } finally {
      if (!isCancelled()) setLoading(false);
    }
  };

  useEffect(() => {
    if (!documentId) return;
    let cancelled = false;
    setActiveTab('preview');
    loadDoc(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [documentId]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const activeDocId = doc?.id ?? documentId;

  const refreshQr = async (id) => {
    try {
      const qrRes = await apiRequest(`/documents/${id}/qr`);
      setQrUrl(qrRes.qrDataUrl);
    } catch {
      // Keep existing QR if refresh fails
    }
  };

  const handleTransition = async (nextState) => {
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest(`/documents/${activeDocId}/transition`, {
        method: 'POST',
        body: JSON.stringify({ next_state: nextState, reason: transitionReason })
      });
      setDoc(res.document);
      setSelectedVersion(res.document.versions?.[0] || null);
      setTransitionReason('');
      await refreshQr(res.document.id);
      onUpdated?.(res.document);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleConvert = async (targetType) => {
    setBusy(true);
    setError('');
    setReversalMsg('');
    try {
      const res = await apiRequest(`/documents/${activeDocId}/convert`, {
        method: 'POST',
        body: JSON.stringify({ target_type: targetType })
      });
      onUpdated?.(res.document);
      const qrRes = await apiRequest(`/documents/${res.document.id}/qr`);
      setDoc(res.document);
      setSelectedVersion(res.document.versions?.[0] || null);
      setHidePrices(Boolean(res.document.hide_prices_on_print));
      setQrUrl(qrRes.qrDataUrl);
      setActiveTab('preview');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleReopenRevision = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest(`/documents/${activeDocId}/revise`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Reopened for line-item revision' })
      });
      setDoc(res.document);
      setSelectedVersion(res.document.versions?.[0] || null);
      await refreshQr(res.document.id);
      onUpdated?.(res.document);
      onEditInPos?.(res.document);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleQuickFullReversal = async () => {
    if (!doc || busy) return;
    const confirmed = window.confirm(
      `Post an immutable full return reversal against ${doc.doc_number}? This cannot be undone.`
    );
    if (!confirmed) return;
    setBusy(true);
    setError('');
    setReversalMsg('');
    try {
      const items = (doc.items || [])
        .filter((i) => i.product_id)
        .map((i) => ({
          product_id: i.product_id,
          quantity: Number(i.quantity),
          unit_price: Number(i.unit_price),
          condition: 'GOOD',
          serial_numbers: i.serial_numbers || []
        }));
      const res = await apiRequest('/inventory/reversals', {
        method: 'POST',
        body: JSON.stringify({
          document_id: doc.id,
          reversal_type: 'SALES_RETURN',
          reason: `Full return reversal against ${doc.doc_number}`,
          items
        })
      });
      const refreshed = await apiRequest(`/documents/${doc.id}`);
      setDoc(refreshed.document);
      setSelectedVersion(refreshed.document.versions?.[0] || null);
      setReversalMsg(`Immutable reversal ${res.reversal.reversal_number} posted.`);
      onUpdated?.(refreshed.document);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDirectPrint = () => {
    const pdfUrl = getDocumentPdfUrl(doc.id, {
      manifest: includeManifest,
      hidePrices: doc.doc_type === 'CHALLAN' ? hidePrices : false,
      download: false
    });
    const iframe = printFrameRef.current;
    if (iframe) {
      iframe.onload = () => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } catch {
          window.open(pdfUrl, '_blank');
        }
      };
      iframe.onerror = () => window.open(pdfUrl, '_blank');
      iframe.src = pdfUrl;
    } else {
      window.open(pdfUrl, '_blank');
    }
  };

  if (!documentId) return null;

  const pdfInlineUrl = doc
    ? getDocumentPdfUrl(doc.id, {
        manifest: includeManifest,
        hidePrices: doc.doc_type === 'CHALLAN' ? hidePrices : false,
        download: false
      })
    : '';

  const pdfDownloadUrl = doc
    ? getDocumentPdfUrl(doc.id, {
        manifest: includeManifest,
        hidePrices: doc.doc_type === 'CHALLAN' ? hidePrices : false,
        download: true
      })
    : '';

  const canConvertToBill =
    doc && doc.doc_type === 'QUOTATION' && ['APPROVED', 'FINALIZED'].includes(doc.status);
  const canConvertToChallan =
    doc && ['QUOTATION', 'BILL'].includes(doc.doc_type) && ['APPROVED', 'FINALIZED'].includes(doc.status);

  return (
    <div
      className="fixed inset-0 z-50 bg-neutral-950/30 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <iframe
        ref={printFrameRef}
        title="Silent Print Frame"
        className="fixed -left-[9999px] top-0 w-px h-px opacity-0 pointer-events-none"
      />
      <div
        className="bg-white w-full max-w-5xl max-h-[90vh] rounded-2xl border border-neutral-200 shadow-xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Clean Minimalist Header */}
        <div className="px-6 py-4 bg-white border-b border-neutral-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {doc ? (
              <>
                <DocTypeBadge type={doc.doc_type} />
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-mono font-semibold text-base text-neutral-900">
                      {doc.doc_number}
                    </h2>
                    <span className="text-[11px] font-mono text-neutral-400">
                      v{doc.current_version}
                    </span>
                    <StatusBadge status={doc.status} />
                  </div>
                  <p className="text-xs text-neutral-500">
                    {doc.tender_code} · {doc.client_name}
                  </p>
                </div>
              </>
            ) : (
              <span className="text-xs text-neutral-500">Loading document...</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {doc && (
              <>
                <button
                  onClick={handleDirectPrint}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-medium transition"
                >
                  <Printer className="w-3.5 h-3.5" /> Print
                </button>
                <a
                  href={pdfDownloadUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-200 hover:bg-neutral-50 text-neutral-700 text-xs font-medium transition"
                >
                  <Download className="w-3.5 h-3.5" /> PDF
                </a>
              </>
            )}
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-neutral-100 text-neutral-400 hover:text-neutral-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Underline Tabs */}
        {doc && (
          <div className="px-6 pt-3 bg-[#FCFCFD] border-b border-neutral-200 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-6">
              {[
                { id: 'preview', label: 'Overview & State' },
                { id: 'pdf', label: 'PDF Preview' },
                { id: 'versions', label: `Versions (${doc.versions?.length || 0})` }
              ].map((t) => (
                <button
                  key={t.id}
                  onClick={() => setActiveTab(t.id)}
                  className={`pb-2.5 text-xs font-medium border-b-2 -mb-px transition ${
                    activeTab === t.id
                      ? 'border-neutral-900 text-neutral-900'
                      : 'border-transparent text-neutral-400 hover:text-neutral-800'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-4 pb-2.5 text-xs text-neutral-600">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeManifest}
                  onChange={(e) => setIncludeManifest(e.target.checked)}
                />
                Serial manifest
              </label>
              {doc.doc_type === 'CHALLAN' && (
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hidePrices}
                    onChange={(e) => setHidePrices(e.target.checked)}
                  />
                  Hide prices
                </label>
              )}
            </div>
          </div>
        )}

        {error && (
          <div className="mx-6 mt-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 bg-[#FAFAFA]">
          {loading ? (
            <div className="py-20 text-center text-xs text-neutral-400">Loading document...</div>
          ) : !doc ? null : activeTab === 'pdf' ? (
            <div className="h-[66vh] rounded-xl overflow-hidden border border-neutral-200 bg-white">
              <iframe title="PDF Preview" src={pdfInlineUrl} className="w-full h-full" />
            </div>
          ) : activeTab === 'versions' ? (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <div className="space-y-2">
                {doc.versions.map((v) => (
                  <button
                    key={v.id}
                    onClick={() => setSelectedVersion(v)}
                    className={`w-full text-left p-3 rounded-xl border transition bg-white ${
                      selectedVersion?.id === v.id
                        ? 'border-neutral-900'
                        : 'border-neutral-200 hover:border-neutral-300'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-semibold text-xs text-neutral-900">
                        Version {v.version_number}
                      </span>
                      <StatusBadge status={v.status} />
                    </div>
                    <p className="text-xs text-neutral-600 mt-1">{v.change_summary}</p>
                    <p className="text-[11px] text-neutral-400 mt-1">
                      {new Date(v.created_at).toLocaleString()} · {v.created_by_name || 'System'}
                    </p>
                  </button>
                ))}
              </div>

              <div className="lg:col-span-2 bg-white rounded-xl border border-neutral-200 p-5">
                {selectedVersion?.snapshot ? (
                  <div>
                    <div className="flex items-center justify-between pb-3 border-b border-neutral-100">
                      <div>
                        <h4 className="text-sm font-semibold text-neutral-900">
                          Snapshot v{selectedVersion.version_number} ({selectedVersion.status})
                        </h4>
                        <p className="text-xs text-neutral-500">{selectedVersion.change_summary}</p>
                      </div>
                      <div className="text-right">
                        <div className="text-[11px] text-neutral-400">Grand total</div>
                        <div className="font-mono font-semibold text-base text-neutral-900">
                          {formatMoney(selectedVersion.snapshot.grand_total, currencySymbol)}
                        </div>
                      </div>
                    </div>

                    <table className="w-full text-xs mt-4">
                      <thead>
                        <tr className="text-left text-neutral-400 border-b border-neutral-100">
                          <th className="py-2">SKU</th>
                          <th className="py-2">Item</th>
                          <th className="py-2 text-right">Qty</th>
                          <th className="py-2 text-right">Rate</th>
                          <th className="py-2 text-right">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100">
                        {(selectedVersion.snapshot.items || []).map((it, idx) => (
                          <tr key={idx}>
                            <td className="py-2.5 font-mono text-neutral-500">{it.sku}</td>
                            <td className="py-2.5">
                              <div className="font-medium text-neutral-900">{it.product_name}</div>
                              {it.serial_numbers?.length > 0 && (
                                <div className="text-[11px] font-mono text-neutral-500">
                                  Serials: {it.serial_numbers.join(', ')}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 text-right tabular-nums">{it.quantity}</td>
                            <td className="py-2.5 text-right tabular-nums">
                              {Number(it.unit_price).toFixed(2)}
                            </td>
                            <td className="py-2.5 text-right font-medium tabular-nums">
                              {Number(it.line_total).toFixed(2)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="text-xs text-neutral-400">Select a version to inspect snapshot.</p>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {/* State Machine & Conversion Controls */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="lg:col-span-2 bg-white border border-neutral-200 rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {STATE_ORDER.map((st, idx) => {
                      const active = doc.status === st;
                      const passed = STATE_ORDER.indexOf(doc.status) > idx;
                      return (
                        <React.Fragment key={st}>
                          <span
                            className={`px-2.5 py-1 rounded-md text-[11px] font-medium border ${
                              active
                                ? 'bg-neutral-900 text-white border-neutral-900'
                                : passed
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-white text-neutral-400 border-neutral-200'
                            }`}
                          >
                            {st}
                          </span>
                          {idx < STATE_ORDER.length - 1 && (
                            <span className="text-neutral-300 text-xs">→</span>
                          )}
                        </React.Fragment>
                      );
                    })}
                    {doc.status === 'CANCELLED' && <StatusBadge status="CANCELLED" />}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={transitionReason}
                      onChange={(e) => setTransitionReason(e.target.value)}
                      placeholder="Optional transition audit note..."
                      className="flex-1 min-w-[180px] px-3 py-1.5 text-xs rounded-lg border border-neutral-200 bg-[#FAFAFA] focus:bg-white"
                    />
                    {(doc.allowed_next_states || []).map((nextState) => (
                      <button
                        key={nextState}
                        disabled={busy}
                        onClick={() => handleTransition(nextState)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                          nextState === 'CANCELLED'
                            ? 'border border-rose-200 text-rose-700 hover:bg-rose-50'
                            : 'bg-neutral-900 text-white hover:bg-neutral-800'
                        }`}
                      >
                        Move to {nextState}
                      </button>
                    ))}
                    {['DRAFT', 'SENT'].includes(doc.status) && onEditInPos && (
                      <button
                        onClick={() => onEditInPos(doc)}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium border border-neutral-200 text-neutral-700 hover:bg-neutral-50"
                      >
                        Edit in POS
                      </button>
                    )}
                    {doc.status === 'APPROVED' && (
                      <button
                        disabled={busy}
                        onClick={handleReopenRevision}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium border border-neutral-200 text-neutral-700 hover:bg-neutral-50"
                      >
                        <RefreshCw className="w-3 h-3" /> New draft revision
                      </button>
                    )}
                  </div>
                </div>

                {/* Conversion Box */}
                <div className="bg-white border border-neutral-200 rounded-xl p-4 flex flex-col justify-between">
                  <div>
                    <div className="text-[11px] font-medium uppercase tracking-wider text-neutral-400">
                      Conversion
                    </div>
                    <p className="text-xs text-neutral-500 mt-1">
                      Generate downstream Bill or Challan under {doc.tender_code}.
                    </p>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {canConvertToBill && (
                      <button
                        disabled={busy}
                        onClick={() => handleConvert('BILL')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-medium"
                      >
                        <ArrowRightCircle className="w-3.5 h-3.5" /> Convert to Bill
                      </button>
                    )}
                    {canConvertToChallan && (
                      <button
                        disabled={busy}
                        onClick={() => handleConvert('CHALLAN')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-200 hover:bg-neutral-50 text-neutral-800 text-xs font-medium"
                      >
                        <ArrowRightCircle className="w-3.5 h-3.5" /> Create Challan
                      </button>
                    )}
                    {doc.doc_type === 'BILL' && doc.status === 'FINALIZED' && (
                      <button
                        disabled={busy}
                        onClick={handleQuickFullReversal}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 hover:bg-rose-50 text-rose-700 text-xs font-medium"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Issue Stock Reversal
                      </button>
                    )}
                    {reversalMsg && (
                      <div className="w-full text-[11px] font-medium text-emerald-700 mt-1">
                        {reversalMsg}
                      </div>
                    )}
                    {!canConvertToBill &&
                      !canConvertToChallan &&
                      !(doc.doc_type === 'BILL' && doc.status === 'FINALIZED') && (
                        <span className="text-[11px] text-neutral-400">
                          {doc.doc_type === 'CHALLAN'
                            ? 'Final dispatch stage.'
                            : 'Approve or finalize to convert.'}
                        </span>
                      )}
                  </div>
                </div>
              </div>

              {/* Clean Document Sheet */}
              <div className="border border-neutral-200 rounded-xl p-6 bg-white">
                <div className="flex flex-wrap justify-between gap-4 pb-4 border-b border-neutral-100">
                  <div>
                    <div className="text-[11px] text-neutral-400">Client &amp; Tender</div>
                    <div className="text-sm font-semibold text-neutral-900 mt-0.5">
                      {doc.client_name}
                    </div>
                    <div className="text-xs text-neutral-500 mt-0.5">
                      <span className="font-mono">{doc.tender_code}</span> · {doc.tender_title}
                    </div>
                    {doc.source_doc_number && (
                      <div className="text-[11px] text-neutral-400 mt-1">
                        Derived from {doc.source_doc_type} {doc.source_doc_number}
                      </div>
                    )}
                  </div>
                  <div className="flex items-start gap-4">
                    <div className="text-right text-xs text-neutral-500 space-y-0.5">
                      <div>
                        Issue:{' '}
                        <span className="text-neutral-900 font-medium">
                          {String(doc.issue_date).slice(0, 10)}
                        </span>
                      </div>
                      {doc.valid_until && (
                        <div>Valid until: {String(doc.valid_until).slice(0, 10)}</div>
                      )}
                      {doc.due_date && <div>Due: {String(doc.due_date).slice(0, 10)}</div>}
                      {doc.vehicle_no && <div>Vehicle: {doc.vehicle_no}</div>}
                    </div>
                    {qrUrl && (
                      <img
                        src={qrUrl}
                        alt="Document Verification QR"
                        className="w-14 h-14 rounded-lg border border-neutral-200 p-0.5"
                      />
                    )}
                  </div>
                </div>

                <table className="w-full text-xs mt-4">
                  <thead>
                    <tr className="text-left text-[11px] font-medium text-neutral-400 border-b border-neutral-100">
                      <th className="py-2">#</th>
                      <th className="py-2">Product &amp; Serials</th>
                      <th className="py-2 text-right">Qty</th>
                      <th className="py-2 text-right">Rate</th>
                      <th className="py-2 text-right">Disc</th>
                      <th className="py-2 text-right">Tax</th>
                      <th className="py-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {doc.items.map((item, idx) => (
                      <tr key={item.id || idx}>
                        <td className="py-3 text-neutral-400">{idx + 1}</td>
                        <td className="py-3">
                          <div className="font-medium text-neutral-900">{item.product_name}</div>
                          <div className="text-[11px] font-mono text-neutral-400">{item.sku}</div>
                          {item.serial_numbers?.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {item.serial_numbers.map((sn) => (
                                <span
                                  key={sn}
                                  className="px-1.5 py-0.5 rounded bg-neutral-100 text-neutral-700 font-mono text-[10px]"
                                >
                                  {sn}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="py-3 text-right tabular-nums">
                          {item.quantity} {item.unit}
                        </td>
                        <td className="py-3 text-right tabular-nums">
                          {Number(item.unit_price).toLocaleString('en-US', {
                            minimumFractionDigits: 2
                          })}
                        </td>
                        <td className="py-3 text-right tabular-nums text-neutral-500">
                          {Number(item.line_discount).toFixed(2)}
                        </td>
                        <td className="py-3 text-right tabular-nums text-neutral-500">
                          {Number(item.tax_rate)}%
                        </td>
                        <td className="py-3 text-right font-medium text-neutral-900 tabular-nums">
                          {Number(item.line_total).toLocaleString('en-US', {
                            minimumFractionDigits: 2
                          })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <div className="mt-4 pt-4 border-t border-neutral-100 flex flex-wrap justify-between items-end gap-4">
                  <div className="text-xs text-neutral-500 max-w-md space-y-1">
                    {doc.notes && <p>{doc.notes}</p>}
                    {doc.terms_conditions && <p className="text-[11px]">{doc.terms_conditions}</p>}
                  </div>
                  <div className="w-60 space-y-1 text-xs">
                    <div className="flex justify-between text-neutral-500">
                      <span>Subtotal</span>
                      <span className="tabular-nums">
                        {formatMoney(doc.subtotal, currencySymbol)}
                      </span>
                    </div>
                    <div className="flex justify-between text-neutral-500">
                      <span>Discount</span>
                      <span className="tabular-nums">
                        - {formatMoney(doc.discount_total, currencySymbol)}
                      </span>
                    </div>
                    <div className="flex justify-between text-neutral-500">
                      <span>Tax</span>
                      <span className="tabular-nums">
                        {formatMoney(doc.tax_total, currencySymbol)}
                      </span>
                    </div>
                    <div className="flex justify-between font-semibold text-sm text-neutral-900 pt-2 border-t border-neutral-200">
                      <span>Grand total</span>
                      <span className="tabular-nums">
                        {formatMoney(doc.grand_total, currencySymbol)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
