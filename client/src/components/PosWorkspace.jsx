import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Printer, Save, Search, Trash2 } from 'lucide-react';
import { apiRequest, formatMoney } from '../lib/api';

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export default function PosWorkspace({
  currencySymbol = '৳',
  editingDocument,
  onClearEditing,
  onOpenPreview,
  preselectedTenderId
}) {
  const [products, setProducts] = useState([]);
  const [tenders, setTenders] = useState([]);
  const [clients, setClients] = useState([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [highlightIdx, setHighlightIdx] = useState(0);

  // Active POS Document State
  const [docType, setDocType] = useState('QUOTATION');
  const [tenderId, setTenderId] = useState('');
  const [subject, setSubject] = useState('');
  const [items, setItems] = useState([]);
  const [docDiscountType, setDocDiscountType] = useState('PERCENT');
  const [docDiscountValue, setDocDiscountValue] = useState(0);
  const [paymentTerms, setPaymentTerms] = useState('Net 30');
  const [validUntil, setValidUntil] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [poReference, setPoReference] = useState('');
  const [dispatchDate, setDispatchDate] = useState(new Date().toISOString().slice(0, 10));
  const [vehicleNo, setVehicleNo] = useState('');
  const [driverName, setDriverName] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [hidePricesOnPrint, setHidePricesOnPrint] = useState(false);
  const [notes, setNotes] = useState('');
  const [changeSummary, setChangeSummary] = useState('');

  const [showNewTender, setShowNewTender] = useState(false);
  const [newTenderTitle, setNewTenderTitle] = useState('');
  const [newTenderClientId, setNewTenderClientId] = useState('');
  const [newTenderRef, setNewTenderRef] = useState('');

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const searchInputRef = useRef(null);
  const itemRefs = useRef([]);
  const saveHandlerRef = useRef(null);
  const savingRef = useRef(false);

  const resetFormFields = () => {
    setDocType('QUOTATION');
    setSubject('');
    setItems([]);
    setDocDiscountType('PERCENT');
    setDocDiscountValue(0);
    setPaymentTerms('Net 30');
    setValidUntil('');
    setDueDate('');
    setPoReference('');
    setDispatchDate(new Date().toISOString().slice(0, 10));
    setVehicleNo('');
    setDriverName('');
    setRecipientName('');
    setHidePricesOnPrint(false);
    setNotes('');
    setChangeSummary('');
  };

  const loadMasterData = async () => {
    const [pRes, tRes, cRes] = await Promise.all([
      apiRequest('/products'),
      apiRequest('/tenders'),
      apiRequest('/clients')
    ]);
    setProducts(pRes.products || []);
    setTenders(tRes.tenders || []);
    setClients(cRes.clients || []);
    if (!tenderId && tRes.tenders?.length && !editingDocument) {
      setTenderId(String(preselectedTenderId || tRes.tenders[0].id));
    }
    if (!newTenderClientId && cRes.clients?.length) {
      setNewTenderClientId(String(cRes.clients[0].id));
    }
  };

  useEffect(() => {
    loadMasterData().catch((e) => setFeedback({ type: 'error', text: e.message }));
  }, []);

  useEffect(() => {
    if (preselectedTenderId && !editingDocument) {
      setTenderId(String(preselectedTenderId));
    }
  }, [preselectedTenderId]);

  useEffect(() => {
    if (!editingDocument) return;
    setDocType(editingDocument.doc_type);
    setTenderId(String(editingDocument.tender_id));
    setSubject(editingDocument.subject || '');
    setDocDiscountType(editingDocument.discount_type || 'PERCENT');
    setDocDiscountValue(Number(editingDocument.discount_value || 0));
    setPaymentTerms(editingDocument.payment_terms || 'Net 30');
    setValidUntil(editingDocument.valid_until ? String(editingDocument.valid_until).slice(0, 10) : '');
    setDueDate(editingDocument.due_date ? String(editingDocument.due_date).slice(0, 10) : '');
    setPoReference(editingDocument.po_reference || '');
    setDispatchDate(
      editingDocument.dispatch_date
        ? String(editingDocument.dispatch_date).slice(0, 10)
        : new Date().toISOString().slice(0, 10)
    );
    setVehicleNo(editingDocument.vehicle_no || '');
    setDriverName(editingDocument.driver_name || '');
    setRecipientName(editingDocument.recipient_name || '');
    setHidePricesOnPrint(Boolean(editingDocument.hide_prices_on_print));
    setNotes(editingDocument.notes || '');
    setChangeSummary('');
    setItems(
      (editingDocument.items || []).map((i, idx) => {
        const prod = products.find((p) => p.id === i.product_id);
        return {
          key: `${i.product_id || i.sku}-${idx}`,
          product_id: i.product_id,
          sku: i.sku,
          product_name: i.product_name,
          description: i.description || '',
          unit: i.unit || 'pcs',
          quantity: Number(i.quantity),
          unit_price: Number(i.unit_price),
          wac_cost: Number(prod?.wac_cost || prod?.cost_price || 0),
          discount_type: i.discount_type || 'PERCENT',
          discount_value: Number(i.discount_value || 0),
          tax_rate: Number(i.tax_rate || 0),
          serialText: (i.serial_numbers || []).join(', '),
          is_serialized: Boolean(prod ? prod.is_serialized : (i.serial_numbers || []).length > 0)
        };
      })
    );
  }, [editingDocument]);

  // Backfill wac_cost / is_serialized once products finish loading during edit
  useEffect(() => {
    if (!editingDocument || !products.length) return;
    setItems((prev) =>
      prev.map((it) => {
        const prod = products.find((p) => p.id === it.product_id);
        if (!prod) return it;
        const wac = Number(prod.wac_cost || prod.cost_price || 0);
        if (it.wac_cost === wac && it.is_serialized === Boolean(prod.is_serialized)) return it;
        return { ...it, wac_cost: wac, is_serialized: Boolean(prod.is_serialized) };
      })
    );
  }, [products, editingDocument]);

  const categories = useMemo(() => {
    const set = new Set(products.map((p) => p.category));
    return ['ALL', ...Array.from(set)];
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'ALL' && p.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode || '').toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [products, search, categoryFilter]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [search, categoryFilter]);

  useEffect(() => {
    itemRefs.current[highlightIdx]?.scrollIntoView({ block: 'nearest' });
  }, [highlightIdx]);

  const addProductToCart = (prod) => {
    setItems((prev) => {
      const idx = prev.findIndex((x) => x.product_id === prod.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        return next;
      }
      return [
        ...prev,
        {
          key: `${prod.id}-${Date.now()}`,
          product_id: prod.id,
          sku: prod.sku,
          product_name: prod.name,
          description: prod.description || '',
          unit: prod.unit || 'pcs',
          quantity: 1,
          unit_price: Number(prod.base_price),
          wac_cost: Number(prod.wac_cost || prod.cost_price || 0),
          discount_type: 'PERCENT',
          discount_value: 0,
          tax_rate: Number(prod.tax_rate || 0),
          serialText: '',
          is_serialized: prod.is_serialized
        }
      ];
    });
  };

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (
        e.key === '/' &&
        !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!savingRef.current) {
          saveHandlerRef.current?.(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleSearchKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx((i) => Math.min(filteredProducts.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && filteredProducts[highlightIdx]) {
      e.preventDefault();
      addProductToCart(filteredProducts[highlightIdx]);
    }
  };

  const updateLine = (key, patch) => {
    setItems((prev) => prev.map((it) => (it.key === key ? { ...it, ...patch } : it)));
  };

  const removeLine = (key) => {
    setItems((prev) => prev.filter((it) => it.key !== key));
  };

  const totals = useMemo(() => {
    let subtotal = 0;
    let itemTax = 0;
    const lineTotals = items.map((it) => {
      const qty = Math.max(0, Number(it.quantity || 0));
      const price = Math.max(0, Number(it.unit_price || 0));
      const discVal = Math.max(0, Number(it.discount_value || 0));
      const taxRate = Math.max(0, Number(it.tax_rate || 0));
      const gross = round2(qty * price);
      const rawDisc =
        it.discount_type === 'FLAT'
          ? discVal
          : round2((gross * discVal) / 100);
      const disc = round2(Math.min(gross, rawDisc));
      const taxable = round2(gross - disc);
      const tax = round2((taxable * taxRate) / 100);
      subtotal = round2(subtotal + taxable);
      itemTax = round2(itemTax + tax);
      return round2(taxable + tax);
    });

    const docDiscVal = Math.max(0, Number(docDiscountValue || 0));
    const rawDocDisc =
      docDiscountType === 'FLAT'
        ? docDiscVal
        : round2((subtotal * docDiscVal) / 100);
    const discountTotal = round2(Math.min(subtotal, rawDocDisc));
    const factor = subtotal > 0 ? (subtotal - discountTotal) / subtotal : 1;
    const taxTotal = round2(itemTax * factor);
    const grandTotal = round2(subtotal - discountTotal + taxTotal);
    return { lineTotals, subtotal, discountTotal, taxTotal, grandTotal };
  }, [items, docDiscountType, docDiscountValue]);

  const handleSaveDocument = async (openPdfAfter = false) => {
    if (savingRef.current) return;
    if (!tenderId) {
      setFeedback({ type: 'error', text: 'Select or create a Tender/Project ID first.' });
      return;
    }
    if (items.length === 0) {
      setFeedback({ type: 'error', text: 'Add at least one product to the document.' });
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setFeedback({ type: '', text: '' });
    try {
      const payload = {
        tender_id: Number(tenderId),
        doc_type: docType,
        subject: subject || undefined,
        payment_terms: paymentTerms,
        valid_until: validUntil || null,
        due_date: dueDate || null,
        po_reference: poReference || null,
        dispatch_date: dispatchDate || null,
        vehicle_no: vehicleNo || null,
        driver_name: driverName || null,
        recipient_name: recipientName || null,
        hide_prices_on_print: docType === 'CHALLAN' ? hidePricesOnPrint : false,
        discount_type: docDiscountType,
        discount_value: Number(docDiscountValue || 0),
        notes,
        change_summary: changeSummary || undefined,
        items: items.map((it) => ({
          product_id: it.product_id,
          sku: it.sku,
          product_name: it.product_name,
          description: it.description,
          unit: it.unit,
          quantity: Number(it.quantity),
          unit_price: Number(it.unit_price),
          discount_type: it.discount_type,
          discount_value: Number(it.discount_value || 0),
          tax_rate: Number(it.tax_rate || 0),
          serial_numbers: (it.serialText || '')
            .split(/[\n,]+/)
            .map((s) => s.trim())
            .filter(Boolean)
        }))
      };

      let saved;
      if (editingDocument) {
        const res = await apiRequest(`/documents/${editingDocument.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload)
        });
        saved = res.document;
        setFeedback({
          type: 'success',
          text: `Saved ${saved.doc_number} as immutable version v${saved.current_version}.`
        });
      } else {
        const res = await apiRequest('/documents', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        saved = res.document;
        setFeedback({
          type: 'success',
          text: `Created ${saved.doc_type} ${saved.doc_number} (v1) under ${saved.tender_code}.`
        });
      }

      if (openPdfAfter && saved) {
        onOpenPreview?.(saved.id);
      }
      resetFormFields();
      onClearEditing?.();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  saveHandlerRef.current = handleSaveDocument;

  const handleCreateTender = async (e) => {
    e.preventDefault();
    if (!newTenderClientId) {
      setFeedback({ type: 'error', text: 'Create a client in Client Master before creating a tender.' });
      return;
    }
    try {
      const res = await apiRequest('/tenders', {
        method: 'POST',
        body: JSON.stringify({
          title: newTenderTitle,
          client_id: Number(newTenderClientId),
          reference_no: newTenderRef
        })
      });
      await loadMasterData();
      setTenderId(String(res.tender.id));
      setShowNewTender(false);
      setNewTenderTitle('');
      setNewTenderRef('');
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-neutral-900">
              {editingDocument
                ? `Edit ${editingDocument.doc_number} (v${editingDocument.current_version} → v${editingDocument.current_version + 1})`
                : 'POS & Document Builder'}
            </h1>
          </div>
          <p className="text-xs text-neutral-500 mt-0.5">
            Select items with <span className="font-mono text-emerald-600 font-bold">/</span> or{' '}
            <span className="font-mono text-emerald-600 font-bold">↑ ↓ Enter</span>, override project pricing, and export
          </p>
        </div>
        {editingDocument && (
          <button
            onClick={() => {
              resetFormFields();
              onClearEditing?.();
            }}
            className="px-3 py-1.5 rounded-xl border border-neutral-200 bg-white text-xs font-semibold text-neutral-700 hover:bg-neutral-50 transition"
          >
            Discard edit
          </button>
        )}
      </div>

      {feedback.text && (
        <div
          className={`flex items-start gap-2 px-4 py-3 rounded-xl border text-xs font-medium ${
            feedback.type === 'error'
              ? 'bg-rose-50/60 border-rose-200 text-rose-700'
              : 'bg-emerald-50/60 border-emerald-200 text-emerald-700'
          }`}
        >
          <span className="flex-shrink-0 mt-0.5">{feedback.type === 'error' ? '⚠' : '✓'}</span>
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Product Selector */}
        <div className="xl:col-span-5 bg-white rounded-2xl border border-neutral-200 shadow-sm flex flex-col max-h-[78vh] overflow-hidden">
          <div className="p-4 border-b border-neutral-100 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Search className="w-4 h-4 text-emerald-600" />
                <span className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">Product Catalog</span>
              </div>
              <span className="text-[10px] font-bold text-neutral-400">{filteredProducts.length} items</span>
            </div>
            <div className="relative">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder="Search SKU, product name, barcode..."
                className="w-full pl-10 pr-9 py-2 text-sm rounded-xl border border-neutral-200 bg-[#FAFAFA] focus:bg-white focus:border-emerald-400 focus:ring-1 focus:ring-emerald-400 outline-none transition"
              />
              <kbd className="absolute right-3 top-1/2 -translate-y-1/2 px-2 py-0.5 text-[10px] font-mono text-neutral-400 bg-white border border-neutral-200 rounded">
                /
              </kbd>
            </div>

            <div className="flex gap-1 overflow-x-auto pb-0.5">
              {categories.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap transition ${
                    categoryFilter === cat
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-neutral-500 hover:bg-neutral-100 hover:text-emerald-600'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-neutral-100">
            {filteredProducts.map((p, idx) => {
              const highlighted = idx === highlightIdx;
              return (
                <button
                  key={p.id}
                  ref={(el) => {
                    itemRefs.current[idx] = el;
                  }}
                  onClick={() => addProductToCart(p)}
                  className={`w-full text-left px-4 py-3.5 transition flex items-center justify-between gap-3 ${
                    highlighted ? 'bg-emerald-50/60 ring-2 ring-emerald-200' : 'hover:bg-neutral-50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] font-bold text-neutral-500">{p.sku}</span>
                      {p.is_serialized && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-violet-600 bg-violet-50 border border-violet-200 px-1.5 py-0.5 rounded">
                          <span className="w-1.5 h-1.5 rounded-full bg-violet-500" /> Serialized
                        </span>
                      )}
                    </div>
                    <div className="font-semibold text-xs text-neutral-900 truncate mt-1">
                      {p.name}
                    </div>
                    <div className="text-[11px] text-neutral-400 mt-0.5">
                      {p.category} · {p.tax_rate}% tax · {p.stock_on_hand} {p.unit} · WAC {formatMoney(p.wac_cost || p.cost_price, currencySymbol)}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono font-semibold text-xs text-neutral-900 tabular-nums">
                      {formatMoney(p.base_price, currencySymbol)}
                    </div>
                    <div className="text-[10px] font-bold text-emerald-600 mt-0.5">+ Add</div>
                  </div>
                </button>
              );
            })}
            {filteredProducts.length === 0 && (
              <div className="py-12 text-center text-xs text-neutral-400">
                No matching products.
              </div>
            )}
          </div>
        </div>

        {/* Right: Document Sheet */}
        <div className="xl:col-span-7 bg-white rounded-2xl border border-neutral-200 shadow-sm flex flex-col overflow-hidden">
          {/* Document Type Bar */}
          <div className="px-5 pt-4 flex items-center justify-between border-b border-neutral-100">
            <div className="flex items-center gap-6">
              {['QUOTATION', 'BILL', 'CHALLAN'].map((dt) => (
                <button
                  key={dt}
                  type="button"
                  disabled={Boolean(editingDocument)}
                  onClick={() => {
                    setDocType(dt);
                    if (dt === 'CHALLAN') setHidePricesOnPrint(true);
                  }}
                  className={`pb-2.5 text-xs font-bold border-b-2 -mb-px transition ${
                    docType === dt
                      ? 'border-emerald-600 text-emerald-700'
                      : 'border-transparent text-neutral-400 hover:text-emerald-600'
                  } ${editingDocument ? 'opacity-60 cursor-not-allowed' : ''}`}
                >
                  {dt.charAt(0) + dt.slice(1).toLowerCase()}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setShowNewTender(!showNewTender)}
              className="pb-2.5 inline-flex items-center gap-1 text-[11px] font-bold text-neutral-600 hover:text-emerald-700"
            >
              <Plus className="w-3 h-3" /> New tender
            </button>
          </div>

          {/* Header Fields */}
          <div className="p-4 border-b border-neutral-100 space-y-2.5 bg-neutral-50/40">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <select
                value={tenderId}
                disabled={Boolean(editingDocument)}
                onChange={(e) => setTenderId(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border border-neutral-200 bg-white font-medium text-neutral-800 focus:border-emerald-400 focus:ring-1 focus:ring-emerald-400 outline-none transition"
              >
                <option value="">Select Tender / Project ID...</option>
                {tenders.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.tender_code} — {t.client_name} ({t.title.slice(0, 28)})
                  </option>
                ))}
              </select>

              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Document subject / reference"
                className="w-full px-3 py-2 text-sm rounded-xl border border-neutral-200 bg-white focus:border-emerald-400 focus:ring-1 focus:ring-emerald-400 outline-none transition"
              />
            </div>

            {showNewTender && (
              <form
                onSubmit={handleCreateTender}
                className="p-3 rounded-xl bg-white border border-neutral-200 grid grid-cols-1 sm:grid-cols-5 gap-2 items-end"
              >
                <input
                  required
                  value={newTenderTitle}
                  onChange={(e) => setNewTenderTitle(e.target.value)}
                  placeholder="Project / Tender title"
                  className="sm:col-span-2 px-3 py-2 text-sm rounded-xl border border-neutral-200 focus:border-emerald-400 outline-none transition"
                />
                <select
                  required
                  value={newTenderClientId}
                  onChange={(e) => setNewTenderClientId(e.target.value)}
                  className="px-3 py-2 text-sm rounded-xl border border-neutral-200 bg-white"
                >
                  {clients.length === 0 && <option value="">No clients yet</option>}
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <input
                  value={newTenderRef}
                  onChange={(e) => setNewTenderRef(e.target.value)}
                  placeholder="RFP Ref # (opt)"
                  className="px-3 py-2 text-sm rounded-xl border border-neutral-200"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold transition"
                >
                  Create
                </button>
              </form>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
              <div>
                <label className="block text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-0.5">Payment terms</label>
                <input
                  type="text"
                  value={paymentTerms}
                  onChange={(e) => setPaymentTerms(e.target.value)}
                  placeholder="Payment terms (Net 30)"
                  className="w-full px-3 py-2 text-sm rounded-xl border border-neutral-200 bg-white focus:border-emerald-400 outline-none transition"
                />
              </div>
              {docType === 'QUOTATION' && (
                <div>
                  <label className="block text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-0.5">Valid until</label>
                  <input
                    type="date"
                    value={validUntil}
                    onChange={(e) => setValidUntil(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-neutral-200 bg-white focus:border-emerald-400 outline-none transition"
                  />
                </div>
              )}
              {docType === 'BILL' && (
                <>
                  <div>
                    <label className="block text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-0.5">Client PO #</label>
                    <input
                      type="text"
                      value={poReference}
                      onChange={(e) => setPoReference(e.target.value)}
                      placeholder="Client PO #"
                      className="w-full px-3 py-2 text-sm rounded-xl border border-neutral-200 bg-white focus:border-emerald-400 outline-none transition"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-0.5">Due date</label>
                    <input
                      type="date"
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-xl border border-neutral-200 bg-white focus:border-emerald-400 outline-none transition"
                    />
                  </div>
                </>
              )}
              {docType === 'CHALLAN' && (
                <>
                  <div>
                    <label className="block text-[10px] font-bold text-neutral-400 uppercase tracking-wider mb-0.5">Vehicle / Courier #</label>
                    <input
                      type="text"
                      value={vehicleNo}
                      onChange={(e) => setVehicleNo(e.target.value)}
                      placeholder="Vehicle / Courier #"
                      className="w-full px-3 py-2 text-sm rounded-xl border border-neutral-200 bg-white focus:border-emerald-400 outline-none transition"
                    />
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-xs text-neutral-600 font-semibold px-2 pb-1.5">
                    <input
                      type="checkbox"
                      checked={hidePricesOnPrint}
                      onChange={(e) => setHidePricesOnPrint(e.target.checked)}
                    />
                    Hide prices on PDF
                  </label>
                </>
              )}
            </div>

            {docType === 'CHALLAN' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={driverName}
                  onChange={(e) => setDriverName(e.target.value)}
                  placeholder="Driver / carrier name"
                  className="px-3 py-2 text-sm rounded-xl border border-neutral-200 bg-white focus:border-emerald-400 outline-none transition"
                />
                <input
                  type="text"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="Recipient name"
                  className="px-3 py-2 text-sm rounded-xl border border-neutral-200 bg-white focus:border-emerald-400 outline-none transition"
                />
              </div>
            )}
          </div>

          {/* Line Items */}
          <div className="flex-1 overflow-y-auto divide-y divide-neutral-100 max-h-[40vh] px-5">
            {items.length === 0 ? (
              <div className="py-16 text-center">
                <span className="text-neutral-300">🧾</span>
                <p className="text-xs font-medium text-neutral-500 mt-3">
                  Select products from the left catalog or press{' '}
                  <kbd className="px-1.5 py-0.5 rounded-lg bg-white border border-neutral-200 font-mono text-[10px] shadow-sm">
                    Enter
                  </kbd>{' '}
                  to add line items.
                </p>
              </div>
            ) : (
              items.map((it, idx) => (
                <div key={it.key} className="py-4 space-y-2.5 hover:bg-neutral-50/60 transition">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="font-mono text-[11px] font-bold text-neutral-400">{it.sku}</span>
                      <span className="text-xs font-bold text-neutral-900 truncate">
                        {it.product_name}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      {it.wac_cost > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            updateLine(it.key, { unit_price: round2(it.wac_cost * 1.25) })
                          }
                          title="Apply WAC + 25% Margin"
                          className="px-2 py-1 rounded-lg border border-neutral-200 text-[10px] font-mono font-semibold text-neutral-500 hover:bg-neutral-100 hover:text-emerald-700 transition"
                        >
                          WAC {Number(it.wac_cost).toLocaleString()} (+25%)
                        </button>
                      )}
                      <span className="font-mono text-xs font-bold text-neutral-900 tabular-nums">
                        {formatMoney(totals.lineTotals[idx], currencySymbol)}
                      </span>
                      <button
                        onClick={() => removeLine(it.key)}
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-neutral-300 hover:text-rose-600 hover:bg-rose-50 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    <div>
                      <label className="block text-[9px] font-bold text-neutral-400 uppercase tracking-wider mb-0.5">Qty</label>
                      <input
                        type="number"
                        min="0.01"
                        step="any"
                        value={it.quantity}
                        onChange={(e) => updateLine(it.key, { quantity: e.target.value })}
                        className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-neutral-200 bg-white tabular-nums focus:border-emerald-400 outline-none transition"
                      />
                    </div>
                    <div>
                      <label className="block text-[9px] font-bold text-neutral-400 uppercase tracking-wider mb-0.5">Rate</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={it.unit_price}
                        onChange={(e) => updateLine(it.key, { unit_price: e.target.value })}
                        className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-neutral-200 bg-white tabular-nums focus:border-emerald-400 outline-none transition"
                      />
                    </div>
                    <div>
                      <label className="block text-[9px] font-bold text-neutral-400 uppercase tracking-wider mb-0.5">Type</label>
                      <select
                        value={it.discount_type}
                        onChange={(e) => updateLine(it.key, { discount_type: e.target.value })}
                        className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-neutral-200 bg-white focus:border-emerald-400 outline-none transition"
                      >
                        <option value="PERCENT">%</option>
                        <option value="FLAT">Flat</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[9px] font-bold text-neutral-400 uppercase tracking-wider mb-0.5">Disc</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={it.discount_value}
                        onChange={(e) => updateLine(it.key, { discount_value: e.target.value })}
                        className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-neutral-200 bg-white tabular-nums focus:border-emerald-400 outline-none transition"
                      />
                    </div>
                    <div>
                      <label className="block text-[9px] font-bold text-neutral-400 uppercase tracking-wider mb-0.5">Tax %</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={it.tax_rate}
                        onChange={(e) => updateLine(it.key, { tax_rate: e.target.value })}
                        className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-neutral-200 bg-white tabular-nums focus:border-emerald-400 outline-none transition"
                      />
                    </div>
                  </div>

                  <input
                    type="text"
                    value={it.serialText}
                    onChange={(e) => updateLine(it.key, { serialText: e.target.value })}
                    placeholder="Serial numbers (comma-separated, optional)"
                    className="w-full px-3 py-1.5 text-sm font-mono rounded-lg border border-neutral-200/80 bg-[#FAFAFA] focus:bg-white focus:border-emerald-400 outline-none transition"
                  />
                </div>
              ))
            )}
          </div>

          {/* Totals Strip + Save Actions */}
          <div className="border-t border-neutral-200 bg-neutral-50/40">
            <div className="px-5 py-2.5 grid grid-cols-1 sm:grid-cols-3 gap-2 border-b border-neutral-100">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-semibold text-neutral-500">Doc disc</span>
                <select
                  value={docDiscountType}
                  onChange={(e) => setDocDiscountType(e.target.value)}
                  className="px-2 py-1 text-sm rounded-lg border border-neutral-200 bg-white"
                >
                  <option value="PERCENT">%</option>
                  <option value="FLAT">Flat</option>
                </select>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={docDiscountValue}
                  onChange={(e) => setDocDiscountValue(e.target.value)}
                  className="w-20 px-2 py-1.5 text-sm rounded-lg border border-neutral-200 bg-white tabular-nums focus:border-emerald-400 outline-none transition"
                />
              </div>
              <input
                type="text"
                value={editingDocument ? changeSummary : notes}
                onChange={(e) =>
                  editingDocument ? setChangeSummary(e.target.value) : setNotes(e.target.value)
                }
                placeholder={
                  editingDocument ? 'Revision summary (e.g. Updated qty)' : 'Document notes...'
                }
                className="sm:col-span-2 px-3 py-2 text-sm rounded-lg border border-neutral-200 bg-white focus:border-emerald-400 outline-none transition"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-neutral-100 border-b border-neutral-100 bg-white">
              <div className="px-4 py-2.5">
                <div className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">Subtotal</div>
                <div className="text-xs font-mono font-semibold text-neutral-900 tabular-nums mt-0.5">
                  {formatMoney(totals.subtotal, currencySymbol)}
                </div>
              </div>
              <div className="px-4 py-2.5">
                <div className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">Discount</div>
                <div className="text-xs font-mono font-bold text-rose-600 tabular-nums mt-0.5">
                  - {formatMoney(totals.discountTotal, currencySymbol)}
                </div>
              </div>
              <div className="px-4 py-2.5">
                <div className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">Tax</div>
                <div className="text-xs font-mono font-semibold text-neutral-900 tabular-nums mt-0.5">
                  {formatMoney(totals.taxTotal, currencySymbol)}
                </div>
              </div>
              <div className="px-4 py-2.5">
                <div className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">Grand total</div>
                <div className="text-sm font-mono font-bold text-emerald-700 tabular-nums mt-0.5">
                  {formatMoney(totals.grandTotal, currencySymbol)}
                </div>
              </div>
            </div>

            <div className="px-5 py-3 flex items-center justify-end gap-2">
              <button
                disabled={saving}
                onClick={() => handleSaveDocument(false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-neutral-200 bg-white hover:bg-neutral-50 text-neutral-800 text-xs font-semibold transition"
              >
                <Save className="w-3.5 h-3.5" />
                {editingDocument ? 'Save version' : 'Save draft'}
              </button>
              <button
                disabled={saving}
                onClick={() => handleSaveDocument(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md shadow-emerald-200/50 transition"
              >
                <Printer className="w-3.5 h-3.5" />
                Save &amp; PDF
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
