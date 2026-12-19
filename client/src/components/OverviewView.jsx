import React, { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Boxes, Barcode, FileText, FolderTree, Plus, ShoppingCart, Sparkles } from 'lucide-react';
import { apiRequest, formatMoney } from '../lib/api';
import { DocTypeBadge, StatusBadge } from './Badge';
import { Chart } from 'react-chartjs-2';
import {
  Chart as ChartJS,
  ArcElement,
  DoughnutController,
  PieController,
  Tooltip,
  Legend,
  Title
} from 'chart.js';

ChartJS.register(
  ArcElement,
  DoughnutController,
  PieController,
  Tooltip,
  Legend,
  Title
);

const card = 'bg-white rounded-2xl border border-neutral-200 shadow-sm';

export default function OverviewView({
  user,
  currencySymbol = '৳',
  refreshKey = 0,
  onNavigate,
  onOpenDoc
}) {
  const [docs, setDocs] = useState([]);
  const [tenders, setTenders] = useState([]);
  const [clients, setClients] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [activeDocTab, setActiveDocTab] = useState('ALL');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setError('');
    Promise.all([
      apiRequest('/documents'),
      apiRequest('/tenders'),
      apiRequest('/clients'),
      apiRequest('/inventory/overview').catch(() => ({ alerts: [] }))
    ])
      .then(([dRes, tRes, cRes, invRes]) => {
        if (!active) return;
        setDocs(dRes.documents || []);
        setTenders(tRes.tenders || []);
        setClients(cRes.clients || []);
        setAlerts(invRes.alerts || []);
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || 'Failed to load workspace overview.');
      });
    return () => {
      active = false;
    };
  }, [refreshKey]);

  const firstName = (user?.full_name || 'User').split(' ')[0];
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : 'Evening';
  const todayFormatted = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric'
  });

  const stats = useMemo(() => {
    const quotes = docs.filter((d) => d.doc_type === 'QUOTATION');
    const bills = docs.filter((d) => d.doc_type === 'BILL');
    const challans = docs.filter((d) => d.doc_type === 'CHALLAN');
    const quotedTotal = quotes.reduce((s, d) => s + Number(d.grand_total || 0), 0);
    const billedTotal = bills
      .filter((d) => d.status !== 'CANCELLED')
      .reduce((s, d) => s + Number(d.grand_total || 0), 0);
    const pendingQuotes = quotes.filter((d) => ['DRAFT', 'SENT'].includes(d.status)).length;
    const finalizedBills = bills.filter((d) => d.status === 'FINALIZED').length;
    return {
      quotesCount: quotes.length,
      billsCount: bills.length,
      challansCount: challans.length,
      quotedTotal,
      billedTotal,
      pendingQuotes,
      finalizedBills,
      totalDocs: docs.length
    };
  }, [docs]);

  const filteredDocs = useMemo(() => {
    if (activeDocTab === 'ALL') return docs.slice(0, 6);
    return docs.filter((d) => d.doc_type === activeDocTab).slice(0, 6);
  }, [docs, activeDocTab]);

  const metric = (label, value, sub, color = 'emerald') => {
    const dot = color === 'emerald' ? 'bg-emerald-500' : color === 'sky' ? 'bg-sky-500' : color === 'violet' ? 'bg-violet-500' : 'bg-neutral-500';
    return (
      <div className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between mb-3">
          <div className="w-8 h-8 rounded-lg flex items-center justify-center text-white font-bold text-xs shadow-sm {dot}">
            <span className="text-[10px]">{label.slice(0, 1).toUpperCase()}</span>
          </div>
          <span className="text-[10px] font-bold text-emerald-600">{sub}</span>
        </div>
        <div className="text-[10px] font-semibold text-neutral-500 uppercase tracking-wider mb-1">{label}</div>
        <div className="text-xl font-bold text-neutral-900 tabular-nums">{value}</div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-4 shadow-sm">
          <div className="flex items-start gap-2">
            <span className="text-rose-600 flex-shrink-0 mt-0.5">⚠</span>
            <p className="text-sm font-medium text-rose-800">{error}</p>
          </div>
        </div>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Header */}
        <div className="lg:col-span-2 space-y-2">
          <div className="flex items-end gap-3">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-neutral-900">
                {greeting}, {firstName}
              </h1>
              <p className="text-xs text-neutral-500 mt-0.5">{todayFormatted}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => onNavigate('tenders')}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-neutral-200 bg-white text-sm font-semibold text-neutral-700 shadow-sm hover:bg-neutral-50 transition"
            >
              <FolderTree className="w-3.5 h-3.5" />
              Tender Tree
            </button>
            <button
              onClick={() => onNavigate('pos')}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-sm font-bold shadow-md shadow-emerald-200/50 hover:bg-emerald-700 transition"
            >
              <Plus className="w-3.5 h-3.5" />
              New POS Document
            </button>
          </div>
        </div>

        {/* Metrics Strip */}
        <div className="lg:col-span-10 grid grid-cols-2 sm:grid-cols-4 gap-3">
          {metric('Quoted pipeline', formatMoney(stats.quotedTotal, currencySymbol), `${stats.quotesCount} quotes`, 'emerald')}
          {metric('Billed revenue', formatMoney(stats.billedTotal, currencySymbol), `${stats.billsCount} bills`, 'sky')}
          {metric('Active tenders', tenders.length, `${clients.length} clients`, 'violet')}
          {metric('Stock alerts', alerts.length, 'threshold watch', 'neutral')}
        </div>

        {/* Main Left Column */}
        <div className="lg:col-span-8 space-y-5">
          {/* Main Report Card */}
          <div className={card}>
            <div className="px-5 pt-5 flex items-center justify-between border-b border-neutral-100 pb-4">
              <div className="flex items-center gap-8 overflow-x-auto">
                {[
                  { id: 'ALL', label: 'All Documents' },
                  { id: 'QUOTATION', label: 'Quotations' },
                  { id: 'BILL', label: 'Bills' },
                  { id: 'CHALLAN', label: 'Challans' }
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setActiveDocTab(t.id)}
                    className={`pb-2 text-xs font-bold border-b-2 transition -mb-px ${
                      activeDocTab === t.id
                        ? 'border-emerald-600 text-emerald-700'
                        : 'border-transparent text-neutral-400 hover:text-neutral-700'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <button
                onClick={() => onNavigate('documents')}
                className="text-xs font-bold text-neutral-500 hover:text-emerald-700 inline-flex items-center gap-1.5 pb-2"
              >
                Registry <ArrowUpRight className="w-3 h-3" />
              </button>
            </div>

            {/* 4-column segmented summary strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-neutral-100 border-b border-neutral-100 bg-neutral-50/40">
              {[
                { label: 'Quoted pipeline', value: formatMoney(stats.quotedTotal, currencySymbol) },
                { label: 'Billed revenue', value: formatMoney(stats.billedTotal, currencySymbol) },
                { label: 'Active tenders', value: `${tenders.length} projects` },
                { label: 'Client accounts', value: `${clients.length} entities` }
              ].map((m) => (
                <div key={m.label} className="p-4">
                  <div className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-1">{m.label}</div>
                  <div className="text-sm font-bold text-neutral-900 tabular-nums">{m.value}</div>
                </div>
              ))}
            </div>

            {/* Recent Documents */}
            <div className="divide-y divide-neutral-100 px-5">
              <div className="flex items-center justify-between py-4 border-b border-neutral-100">
                <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">Recent Documents</span>
                {filteredDocs.length > 0 && (
                  <span className="text-[10px] font-bold text-emerald-600">{filteredDocs.length} shown</span>
                )}
              </div>
              {filteredDocs.map((d) => (
                <button
                  key={d.id}
                  onClick={() => onOpenDoc(d.id)}
                  className="w-full px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-emerald-50/40 transition border-b border-neutral-50 text-left last:border-0"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <DocTypeBadge type={d.doc_type} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-neutral-800">
                          {d.doc_number}
                        </span>
                        <span className="text-[10px] font-medium text-neutral-400 font-mono">
                          v{d.current_version}
                        </span>
                        <StatusBadge status={d.status} />
                      </div>
                      <p className="text-[11px] text-neutral-500 truncate mt-1">
                        {d.client_name} · {d.tender_code}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-bold text-neutral-800 tabular-nums">
                      {formatMoney(d.grand_total, currencySymbol)}
                    </div>
                    <div className="text-[10px] text-neutral-400 font-medium">
                      {String(d.issue_date).slice(0, 10)}
                    </div>
                  </div>
                </button>
              ))}
              {filteredDocs.length === 0 && (
                <div className="px-5 py-12 text-center">
                  <span className="text-neutral-300 flex-shrink-0">📭</span>
                  <p className="text-[11px] font-medium text-neutral-500 mt-3">
                    No documents in this category yet.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Bottom Card: Tri-Document Mix */}
          <div className={card}>
            <div className="px-5 pt-5 flex items-center justify-between border-b border-neutral-100 pb-4">
              <div>
                <div className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-1">Tri-Document Mix</div>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-lg font-bold text-neutral-900 tabular-nums">{docs.length}</span>
                  <span className="text-[10px] text-neutral-400 font-medium">generated records</span>
                </div>
              </div>
              <button
                onClick={() => onNavigate('documents')}
                className="px-2.5 py-1 rounded-lg border border-neutral-200 text-[10px] font-bold text-neutral-600 hover:bg-neutral-50 hover:text-emerald-700 transition"
              >
                Details
              </button>
            </div>

            <div className="flex justify-center py-4 px-5">
              <div className="relative w-52 h-52">
                {stats.totalDocs > 0 ? (
                  <Chart
                    type="doughnut"
                    data={{
                      labels: ['Quotations', 'Bills', 'Challans'],
                      datasets: [
                        {
                          data: [stats.quotesCount, stats.billsCount, stats.challansCount],
                          backgroundColor: ['#60a5fa', '#34d399', '#a78bfa'],
                          borderWidth: 0,
                          hoverOffset: 4
                        }
                      ]
                    }}
                    options={{
                      responsive: true,
                      maintainAspectRatio: false,
                      cutout: '70%',
                      plugins: {
                        legend: { display: false },
                        tooltip: {
                          enabled: true,
                          callbacks: {
                            label: (ctx) => {
                              const total = ctx.dataset.data.reduce((a, b) => a + b, 0);
                              const pct = total > 0 ? `${((ctx.parsed / total) * 100).toFixed(0)}%` : '0%';
                              return `${ctx.label}: ${ctx.parsed} (${pct})`;
                            }
                          }
                        }
                      }
                    }}
                  />
                ) : (
                  <div className="w-full h-full rounded-full border-[24px] border-neutral-100" />
                )}
                <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center">
                  <span className="text-lg font-bold text-neutral-900 tabular-nums">{stats.totalDocs}</span>
                  <span className="text-[10px] text-neutral-400 font-medium">total</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap justify-center gap-4 text-[10px] text-neutral-500 px-5 pb-5">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-sky-500" /> Quotations ({stats.quotesCount})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> Bills ({stats.billsCount})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-violet-500" /> Challans ({stats.challansCount})
              </span>
            </div>
          </div>
        </div>

        {/* Right Summary Panel */}
        <div className="lg:col-span-4 space-y-5">
          <div className={card}>
            <div className="px-5 pt-5 border-b border-neutral-100 pb-4">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-neutral-400" />
                <h2 className="text-sm font-bold text-neutral-800">Workspace Brief</h2>
              </div>
              <span className="text-[10px] font-bold text-neutral-300 uppercase tracking-wider mt-0.5 block">Sprint 3</span>
            </div>
            <div className="px-5 pb-5">
              <p className="text-[11px] leading-relaxed text-neutral-600 mb-4">
                You have <span className="font-bold text-neutral-800">{stats.pendingQuotes}</span> open quotation(s)
                in Draft or Sent state,{' '}
                <span className="font-bold text-neutral-800">{stats.finalizedBills}</span> finalized tax bill(s),
                and{' '}
                <span className="font-bold text-neutral-800">{alerts.length}</span> active stock alert(s).
              </p>

              {/* Mini Pipeline Card */}
              <div className="rounded-xl border border-neutral-200 bg-neutral-50/40 p-4">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">Pipeline Conversion</span>
                  <button
                    onClick={() => onNavigate('tenders')}
                    className="px-2 py-0.5 rounded border border-neutral-200 bg-white text-[9px] font-bold text-neutral-600 hover:text-neutral-900 transition"
                  >
                    View Tree
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { label: 'Quotes', count: stats.quotesCount, color: '#60a5fa' },
                    { label: 'Bills', count: stats.billsCount, color: '#34d399' },
                    { label: 'Challans', count: stats.challansCount, color: '#a78bfa' }
                  ].map((item) => {
                    const remainder = Math.max(0, stats.totalDocs - item.count);
                    const chartData = stats.totalDocs > 0 ? [item.count, remainder] : [0, 1];
                    return (
                      <div key={item.label} className="flex flex-col gap-1.5">
                        <div className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">{item.label}</div>
                        <div className="text-sm font-bold text-neutral-900 tabular-nums">{item.count}</div>
                        <div className="relative h-6 w-6 mx-auto">
                          <Chart
                            type="doughnut"
                            data={{
                              labels: [item.label, 'Other'],
                              datasets: [
                                {
                                  data: chartData,
                                  backgroundColor: [item.color, '#e5e7eb'],
                                  borderWidth: 0
                                }
                              ]
                            }}
                            options={{
                              responsive: true,
                              maintainAspectRatio: false,
                              cutout: '72%',
                              plugins: { legend: { display: false }, tooltip: { enabled: false } }
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Quick Actions */}
          <div className={card}>
            <div className="px-5 pt-5 border-b border-neutral-100 pb-4">
              <h2 className="text-xs font-bold text-neutral-400 uppercase tracking-wider">Quick Actions</h2>
            </div>
            <div className="px-5 pb-5 space-y-2">
              {[
                { label: 'Create quotation in keyboard POS', tab: 'pos', icon: ShoppingCart },
                { label: 'Inspect inventory reservations & alerts', tab: 'inventory', icon: Boxes },
                { label: 'Scan serials & manage RMA quarantine', tab: 'serials', icon: Barcode },
                { label: 'Inspect tender relational tree', tab: 'tenders', icon: FolderTree }
              ].map((a) => {
                const Icon = a.icon;
                return (
                  <button
                    key={a.tab}
                    onClick={() => onNavigate(a.tab)}
                    className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border border-neutral-200 bg-white text-sm font-semibold text-neutral-700 shadow-sm hover:bg-emerald-50/50 hover:border-emerald-200 transition"
                  >
                    <div className="flex items-center gap-2.5">
                      <Icon className="w-3.5 h-3.5 text-neutral-400" />
                      <span>{a.label}</span>
                    </div>
                    <FileText className="w-3.5 h-3.5 text-neutral-400" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
