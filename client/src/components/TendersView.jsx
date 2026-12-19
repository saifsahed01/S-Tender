import React, { useEffect, useState } from 'react';
import { ArrowUpRight, FolderTree, GitBranch, Plus, Search } from 'lucide-react';
import { apiRequest, formatMoney } from '../lib/api';
import { DocTypeBadge, StatusBadge } from './Badge';

function TreeNode({ node, currencySymbol, depth = 0, onOpenDoc }) {
  return (
    <div className={depth > 0 ? 'ml-5 pl-4 border-l border-neutral-200 mt-2' : 'mt-2'}>
      <div className="p-3.5 rounded-xl border border-neutral-200/90 bg-white hover:border-neutral-300 transition flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <DocTypeBadge type={node.doc_type} />
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono font-semibold text-xs text-neutral-900">
                {node.doc_number}
              </span>
              <span className="text-[11px] font-mono text-neutral-400">
                v{node.current_version}
              </span>
              <StatusBadge status={node.status} />
            </div>
            <div className="text-[11px] text-neutral-500 truncate mt-0.5">
              {node.subject || 'Untitled'} · {node.item_count} item(s) ·{' '}
              {String(node.issue_date).slice(0, 10)}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span className="font-mono font-medium text-xs text-neutral-900 tabular-nums">
            {formatMoney(node.grand_total, currencySymbol)}
          </span>
          <button
            onClick={() => onOpenDoc(node.id)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-neutral-200 hover:bg-neutral-50 text-neutral-800 text-[11px] font-medium"
          >
            Inspect <ArrowUpRight className="w-3 h-3" />
          </button>
        </div>
      </div>

      {node.children?.map((child) => (
        <TreeNode
          key={child.id}
          node={child}
          currencySymbol={currencySymbol}
          depth={depth + 1}
          onOpenDoc={onOpenDoc}
        />
      ))}
    </div>
  );
}

export default function TendersView({
  currencySymbol = '৳',
  refreshKey = 0,
  onOpenDoc,
  onCreateInPos
}) {
  const [tenders, setTenders] = useState([]);
  const [clients, setClients] = useState([]);
  const [selectedTenderId, setSelectedTenderId] = useState(null);
  const [tenderDetail, setTenderDetail] = useState(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    title: '',
    client_id: '',
    reference_no: '',
    submission_deadline: '',
    notes: ''
  });

  const loadClients = async () => {
    try {
      const cRes = await apiRequest('/clients');
      setClients(cRes.clients || []);
      if (!form.client_id && cRes.clients?.length) {
        setForm((f) => ({ ...f, client_id: String(cRes.clients[0].id) }));
      }
    } catch (err) {
      setError(err.message);
    }
  };

  const loadTenders = async () => {
    try {
      setError('');
      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      if (statusFilter) qs.set('status', statusFilter);
      const tRes = await apiRequest(`/tenders?${qs.toString()}`);
      setTenders(tRes.tenders || []);
      if (!selectedTenderId && tRes.tenders?.length) {
        setSelectedTenderId(tRes.tenders[0].id);
      }
    } catch (err) {
      setError(err.message);
    }
  };

  const loadDetail = async (id) => {
    if (!id) return;
    try {
      const res = await apiRequest(`/tenders/${id}`);
      setTenderDetail(res);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadClients();
  }, []);

  useEffect(() => {
    loadTenders();
  }, [search, statusFilter, refreshKey]);

  useEffect(() => {
    if (selectedTenderId) loadDetail(selectedTenderId);
  }, [selectedTenderId, refreshKey]);

  const handleCreate = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const res = await apiRequest('/tenders', {
        method: 'POST',
        body: JSON.stringify({ ...form, client_id: Number(form.client_id) })
      });
      setShowCreate(false);
      setForm({
        title: '',
        client_id: String(clients[0]?.id || ''),
        reference_no: '',
        submission_deadline: '',
        notes: ''
      });
      await loadTenders();
      setSelectedTenderId(res.tender.id);
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-neutral-900">
            Tenders &amp; Document Tree
          </h1>
          <p className="text-xs text-neutral-500 mt-0.5">
            Quotations, bills, and challans grouped under unified Tender / Project IDs
          </p>
        </div>
        <button
          onClick={() => setShowCreate(!showCreate)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-medium"
        >
          <Plus className="w-3.5 h-3.5" /> New tender
        </button>
      </div>

      {error && (
        <div className="px-4 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
          {error}
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="p-4 rounded-xl bg-white border border-neutral-200 grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
        >
          <div className="md:col-span-2">
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">
              Tender / Project title
            </label>
            <input
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="e.g. Regional Power Grid Telemetry Network"
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-neutral-200"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Client</label>
            <select
              required
              value={form.client_id}
              onChange={(e) => setForm({ ...form, client_id: e.target.value })}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
            >
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">
              RFP Ref #
            </label>
            <div className="flex gap-2">
              <input
                value={form.reference_no}
                onChange={(e) => setForm({ ...form, reference_no: e.target.value })}
                placeholder="RFP Ref #"
                className="w-full px-3 py-1.5 text-xs rounded-lg border border-neutral-200"
              />
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-lg bg-neutral-900 text-white text-xs font-medium shrink-0"
              >
                Create
              </button>
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">
              Submission deadline
            </label>
            <input
              type="date"
              value={form.submission_deadline}
              onChange={(e) => setForm({ ...form, submission_deadline: e.target.value })}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">
              Notes (optional)
            </label>
            <input
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Scope summary or bid requirements..."
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-neutral-200"
            />
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left List */}
        <div className="lg:col-span-5 bg-white rounded-xl border border-neutral-200/90 flex flex-col max-h-[75vh] overflow-hidden">
          <div className="p-3 border-b border-neutral-100 flex gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter Tender ID, title, client..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-neutral-200 bg-[#FAFAFA] focus:bg-white focus:border-neutral-400"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white text-neutral-700"
            >
              <option value="">All</option>
              {['OPEN', 'IN_PROGRESS', 'WON', 'FULFILLED', 'LOST', 'CANCELLED'].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-neutral-100">
            {tenders.map((t) => {
              const selected = selectedTenderId === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setSelectedTenderId(t.id)}
                  className={`w-full text-left px-4 py-3.5 transition ${
                    selected ? 'bg-neutral-50 border-l-2 border-l-neutral-900' : 'hover:bg-neutral-50/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-medium text-xs text-neutral-900">
                      {t.tender_code}
                    </span>
                    <StatusBadge status={t.status} />
                  </div>
                  <div className="font-medium text-xs text-neutral-900 mt-1 line-clamp-1">
                    {t.title}
                  </div>
                  <div className="text-[11px] text-neutral-500 mt-0.5">{t.client_name}</div>
                  <div className="mt-2 flex items-center justify-between text-[11px] text-neutral-400">
                    <span>
                      Q:{t.quote_count} · B:{t.bill_count} · C:{t.challan_count}
                    </span>
                    <span className="font-mono font-medium text-neutral-700 tabular-nums">
                      {formatMoney(t.billed_total, currencySymbol)}
                    </span>
                  </div>
                </button>
              );
            })}
            {tenders.length === 0 && (
              <div className="py-12 px-4 text-center text-xs text-neutral-400">
                No tenders match the current filters.
              </div>
            )}
          </div>
        </div>

        {/* Right Relational Document Tree */}
        <div className="lg:col-span-7 bg-white rounded-xl border border-neutral-200/90 p-5 min-h-[500px]">
          {tenderDetail ? (
            <div className="space-y-5">
              <div className="pb-4 border-b border-neutral-100 flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-neutral-900">
                      {tenderDetail.tender.tender_code}
                    </span>
                    <StatusBadge status={tenderDetail.tender.status} />
                    {tenderDetail.tender.reference_no && (
                      <span className="text-[11px] font-mono text-neutral-400">
                        · {tenderDetail.tender.reference_no}
                      </span>
                    )}
                  </div>
                  <h2 className="text-base font-semibold text-neutral-900 mt-1.5">
                    {tenderDetail.tender.title}
                  </h2>
                  <p className="text-xs text-neutral-500 mt-1">
                    {tenderDetail.tender.client_name} · {tenderDetail.tender.payment_terms} · Credit{' '}
                    {formatMoney(tenderDetail.tender.credit_limit, currencySymbol)}
                  </p>
                </div>
                <button
                  onClick={() => onCreateInPos(tenderDetail.tender.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-medium"
                >
                  <Plus className="w-3.5 h-3.5" /> New doc in POS
                </button>
              </div>

              <div>
                <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wider text-neutral-400 mb-3">
                  <GitBranch className="w-3.5 h-3.5" />
                  Relational Document Tree ({tenderDetail.documents.length})
                </div>

                {tenderDetail.document_tree.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-neutral-200 p-10 text-center">
                    <FolderTree className="w-6 h-6 text-neutral-300 mx-auto mb-2" />
                    <p className="text-xs text-neutral-400">
                      No documents linked yet. Create a quotation from POS.
                    </p>
                  </div>
                ) : (
                  <div>
                    {tenderDetail.document_tree.map((node) => (
                      <TreeNode
                        key={node.id}
                        node={node}
                        currencySymbol={currencySymbol}
                        onOpenDoc={onOpenDoc}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="py-20 text-center text-xs text-neutral-400">
              Select a tender to inspect its document tree.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
