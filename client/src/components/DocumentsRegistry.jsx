import React, { useEffect, useState } from 'react';
import { Eye, Printer, Search } from 'lucide-react';
import { apiRequest, formatMoney, getDocumentPdfUrl } from '../lib/api';
import { DocTypeBadge, StatusBadge } from './Badge';

export default function DocumentsRegistry({
  currencySymbol = '৳',
  onOpenDoc,
  refreshKey,
  initialDocType = '',
  initialSearch = ''
}) {
  const [docs, setDocs] = useState([]);
  const [docType, setDocType] = useState(initialDocType);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState(initialSearch);
  const [error, setError] = useState('');

  useEffect(() => {
    setDocType(initialDocType);
  }, [initialDocType]);

  useEffect(() => {
    setSearch(initialSearch);
  }, [initialSearch]);

  useEffect(() => {
    let active = true;
    setError('');
    const qs = new URLSearchParams();
    if (docType) qs.set('doc_type', docType);
    if (status) qs.set('status', status);
    if (search) qs.set('search', search);
    apiRequest(`/documents?${qs.toString()}`)
      .then((r) => {
        if (active) setDocs(r.documents || []);
      })
      .catch((err) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [docType, status, search, refreshKey]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-neutral-900">Documents</h1>
          <p className="text-xs text-neutral-500 mt-0.5">
            Quotations, tax bills, and delivery challans across all tender projects
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter doc #, tender, client..."
              className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white w-56 focus:border-neutral-400"
            />
          </div>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white text-neutral-700"
          >
            <option value="">All states</option>
            {['DRAFT', 'SENT', 'APPROVED', 'FINALIZED', 'CANCELLED'].map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="px-4 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
          {error}
        </div>
      )}

      {/* Minimalist Card with Underline Tabs */}
      <div className="bg-white rounded-xl border border-neutral-200/90 overflow-hidden">
        <div className="px-5 pt-3.5 flex items-center gap-6 border-b border-neutral-200/80">
          {[
            { id: '', label: 'All' },
            { id: 'QUOTATION', label: 'Quotations' },
            { id: 'BILL', label: 'Bills' },
            { id: 'CHALLAN', label: 'Challans' }
          ].map((t) => (
            <button
              key={t.label}
              onClick={() => setDocType(t.id)}
              className={`pb-3 text-xs font-medium border-b-2 -mb-px transition ${
                docType === t.id
                  ? 'border-neutral-900 text-neutral-900'
                  : 'border-transparent text-neutral-500 hover:text-neutral-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[11px] font-medium text-neutral-400 border-b border-neutral-100 bg-[#FCFCFD]">
                <th className="px-5 py-2.5">Document</th>
                <th className="px-4 py-2.5">Type</th>
                <th className="px-4 py-2.5">Tender &amp; Client</th>
                <th className="px-4 py-2.5">State</th>
                <th className="px-4 py-2.5">Ver</th>
                <th className="px-4 py-2.5">Source</th>
                <th className="px-4 py-2.5 text-right">Amount</th>
                <th className="px-5 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {docs.map((d) => (
                <tr key={d.id} className="hover:bg-neutral-50/70 transition">
                  <td className="px-5 py-3 font-mono font-medium text-neutral-900">{d.doc_number}</td>
                  <td className="px-4 py-3">
                    <DocTypeBadge type={d.doc_type} />
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-neutral-900">{d.client_name}</div>
                    <div className="text-[11px] text-neutral-400">
                      <span className="font-mono">{d.tender_code}</span> · {d.subject}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={d.status} />
                  </td>
                  <td className="px-4 py-3 font-mono text-neutral-500">
                    v{d.current_version}
                  </td>
                  <td className="px-4 py-3 font-mono text-neutral-500">
                    {d.source_doc_number || '—'}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-medium text-neutral-900 tabular-nums">
                    {formatMoney(d.grand_total, currencySymbol)}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        onClick={() => onOpenDoc(d.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-neutral-200 bg-white hover:bg-neutral-50 text-neutral-800 text-[11px] font-medium"
                      >
                        <Eye className="w-3 h-3" /> Open
                      </button>
                      <a
                        href={getDocumentPdfUrl(d.id, {
                          manifest: true,
                          hidePrices: d.hide_prices_on_print
                        })}
                        target="_blank"
                        rel="noreferrer"
                        className="p-1.5 rounded-md border border-neutral-200 hover:bg-neutral-50 text-neutral-600"
                        title="Open PDF"
                      >
                        <Printer className="w-3 h-3" />
                      </a>
                    </div>
                  </td>
                </tr>
              ))}
              {docs.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-neutral-400 text-xs">
                    No documents match the current filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
