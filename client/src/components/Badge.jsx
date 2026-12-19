import React from 'react';

const STATUS_CONFIG = {
  DRAFT: { dot: 'bg-neutral-400', text: 'text-neutral-700', bg: 'bg-neutral-50 border-neutral-200' },
  SENT: { dot: 'bg-sky-500', text: 'text-sky-700', bg: 'bg-sky-50/60 border-sky-200/80' },
  APPROVED: { dot: 'bg-emerald-500', text: 'text-emerald-700', bg: 'bg-emerald-50/60 border-emerald-200/80' },
  FINALIZED: { dot: 'bg-emerald-900', text: 'text-emerald-900', bg: 'bg-emerald-100/80 border-emerald-300' },
  CANCELLED: { dot: 'bg-rose-500', text: 'text-rose-700', bg: 'bg-rose-50/60 border-rose-200/80' },
  OPEN: { dot: 'bg-amber-500', text: 'text-amber-700', bg: 'bg-amber-50/60 border-amber-200/80' },
  IN_PROGRESS: { dot: 'bg-sky-500', text: 'text-sky-700', bg: 'bg-sky-50/60 border-sky-200/80' },
  WON: { dot: 'bg-emerald-500', text: 'text-emerald-700', bg: 'bg-emerald-50/60 border-emerald-200/80' },
  LOST: { dot: 'bg-rose-500', text: 'text-rose-700', bg: 'bg-rose-50/60 border-rose-200/80' },
  FULFILLED: { dot: 'bg-emerald-600', text: 'text-emerald-800', bg: 'bg-emerald-50 border-emerald-200' },
  ACTIVE: { dot: 'bg-emerald-500', text: 'text-emerald-700', bg: 'bg-emerald-50/60 border-emerald-200/80' },
  CONSUMED: { dot: 'bg-neutral-900', text: 'text-neutral-800', bg: 'bg-neutral-100 border-neutral-200' },
  RELEASED: { dot: 'bg-neutral-400', text: 'text-neutral-600', bg: 'bg-neutral-50 border-neutral-200' },
  EXPIRED: { dot: 'bg-amber-500', text: 'text-amber-700', bg: 'bg-amber-50/60 border-amber-200/80' },
  RECEIVED: { dot: 'bg-emerald-500', text: 'text-emerald-700', bg: 'bg-emerald-50/60 border-emerald-200/80' },
  RESERVED: { dot: 'bg-amber-500', text: 'text-amber-700', bg: 'bg-amber-50/60 border-amber-200/80' },
  ALLOCATED: { dot: 'bg-sky-500', text: 'text-sky-700', bg: 'bg-sky-50/60 border-sky-200/80' },
  DISPATCHED: { dot: 'bg-violet-500', text: 'text-violet-700', bg: 'bg-violet-50/60 border-violet-200/80' },
  INSTALLED: { dot: 'bg-neutral-900', text: 'text-neutral-900', bg: 'bg-neutral-100 border-neutral-300' },
  RETURNED: { dot: 'bg-sky-400', text: 'text-sky-700', bg: 'bg-sky-50 border-sky-200' },
  DEFECTIVE: { dot: 'bg-rose-500', text: 'text-rose-700', bg: 'bg-rose-50/60 border-rose-200/80' },
  QUARANTINED: { dot: 'bg-rose-500', text: 'text-rose-700', bg: 'bg-rose-50/60 border-rose-200/80' },
  REPAIRED_RESTOCKED: { dot: 'bg-emerald-500', text: 'text-emerald-700', bg: 'bg-emerald-50 border-emerald-200' },
  RETURNED_TO_VENDOR: { dot: 'bg-sky-500', text: 'text-sky-700', bg: 'bg-sky-50 border-sky-200' },
  WRITTEN_OFF: { dot: 'bg-neutral-500', text: 'text-neutral-700', bg: 'bg-neutral-100 border-neutral-200' },
  WARNING: { dot: 'bg-amber-500', text: 'text-amber-700', bg: 'bg-amber-50/60 border-amber-200/80' },
  CRITICAL: { dot: 'bg-rose-600', text: 'text-rose-700', bg: 'bg-rose-50 border-rose-200' },
  PENDING: { dot: 'bg-amber-500', text: 'text-amber-700', bg: 'bg-amber-50/60 border-amber-200/80' },
  ORDERED: { dot: 'bg-sky-500', text: 'text-sky-700', bg: 'bg-sky-50/60 border-sky-200/80' },
  PARTIALLY_RECEIVED: { dot: 'bg-violet-500', text: 'text-violet-700', bg: 'bg-violet-50/60 border-violet-200/80' },
  CLOSED: { dot: 'bg-neutral-700', text: 'text-neutral-700', bg: 'bg-neutral-100 border-neutral-200' },
  UNPAID: { dot: 'bg-rose-500', text: 'text-rose-700', bg: 'bg-rose-50/60 border-rose-200/80' },
  PARTIAL: { dot: 'bg-amber-500', text: 'text-amber-700', bg: 'bg-amber-50/60 border-amber-200/80' },
  PAID: { dot: 'bg-emerald-500', text: 'text-emerald-700', bg: 'bg-emerald-50/60 border-emerald-200/80' },
  CLEARED: { dot: 'bg-emerald-500', text: 'text-emerald-700', bg: 'bg-emerald-50/60 border-emerald-200/80' },
  BOUNCED: { dot: 'bg-rose-600', text: 'text-rose-700', bg: 'bg-rose-50 border-rose-200' },
  ON_HOLD: { dot: 'bg-amber-500', text: 'text-amber-700', bg: 'bg-amber-50/60 border-amber-200/80' },
  INACTIVE: { dot: 'bg-neutral-400', text: 'text-neutral-600', bg: 'bg-neutral-50 border-neutral-200' },
  IN_RMA: { dot: 'bg-amber-500', text: 'text-amber-700', bg: 'bg-amber-50/60 border-amber-200/80' },
  RESOLVED: { dot: 'bg-emerald-500', text: 'text-emerald-700', bg: 'bg-emerald-50/60 border-emerald-200/80' },
  ACKNOWLEDGED: { dot: 'bg-sky-500', text: 'text-sky-700', bg: 'bg-sky-50/60 border-sky-200/80' }
};

const TYPE_CONFIG = {
  QUOTATION: { dot: 'bg-sky-500', label: 'Quotation' },
  BILL: { dot: 'bg-emerald-500', label: 'Bill' },
  CHALLAN: { dot: 'bg-violet-500', label: 'Challan' }
};

export function StatusBadge({ status }) {
  const cfg = STATUS_CONFIG[status] || STATUS_CONFIG.DRAFT;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-bold border ${cfg.bg} ${cfg.text}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} />
      {status}
    </span>
  );
}

export function DocTypeBadge({ type }) {
  const cfg = TYPE_CONFIG[type] || { dot: 'bg-neutral-500', label: type };
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-bold bg-white border border-neutral-200 text-neutral-700">
      <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} />
      {cfg.label}
    </span>
  );
}
