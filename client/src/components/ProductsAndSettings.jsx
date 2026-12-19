import React, { useEffect, useState } from 'react';
import { Plus, Save } from 'lucide-react';
import { apiRequest, formatMoney } from '../lib/api';

export function ProductsView({ currencySymbol = '৳' }) {
  const [products, setProducts] = useState([]);
  const [showAdd, setShowAdd] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [form, setForm] = useState({
    sku: '',
    name: '',
    category: 'Networking',
    unit: 'pcs',
    base_price: 0,
    tax_rate: 5,
    is_serialized: true,
    stock_on_hand: 10
  });

  const load = async () => {
    try {
      const r = await apiRequest('/products');
      setProducts(r.products || []);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };
  useEffect(() => {
    load();
  }, []);

  const handleAdd = async (e) => {
    e.preventDefault();
    setFeedback({ type: '', text: '' });
    try {
      await apiRequest('/products', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          base_price: Number(form.base_price || 0),
          tax_rate: Number(form.tax_rate || 0),
          stock_on_hand: Number(form.stock_on_hand || 0)
        })
      });
      setShowAdd(false);
      setForm({
        sku: '',
        name: '',
        category: 'Networking',
        unit: 'pcs',
        base_price: 0,
        tax_rate: 5,
        is_serialized: true,
        stock_on_hand: 10
      });
      setFeedback({ type: 'success', text: 'Product added to catalog.' });
      load();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-neutral-900">Product Catalog</h1>
          <p className="text-xs text-neutral-500 mt-0.5">
            SKUs, base pricing, tax rates, and unit serialization flags
          </p>
        </div>
        <button
          onClick={() => setShowAdd(!showAdd)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-medium"
        >
          <Plus className="w-3.5 h-3.5" /> Add product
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

      {showAdd && (
        <form
          onSubmit={handleAdd}
          className="p-4 bg-white rounded-xl border border-neutral-200 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
        >
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">SKU *</label>
            <input
              required
              placeholder="e.g. NET-SW-24P"
              value={form.sku}
              onChange={(e) => setForm({ ...form, sku: e.target.value })}
              className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Product name *</label>
            <input
              required
              placeholder="Product Name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Category</label>
            <input
              placeholder="Category"
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Base price</label>
            <input
              type="number"
              min="0"
              step="any"
              placeholder="Base Price"
              value={form.base_price}
              onChange={(e) => setForm({ ...form, base_price: e.target.value })}
              className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Tax %</label>
            <input
              type="number"
              min="0"
              step="any"
              placeholder="Tax %"
              value={form.tax_rate}
              onChange={(e) => setForm({ ...form, tax_rate: e.target.value })}
              className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Unit</label>
            <input
              placeholder="pcs / box / m"
              value={form.unit}
              onChange={(e) => setForm({ ...form, unit: e.target.value })}
              className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Opening stock</label>
            <input
              type="number"
              min="0"
              value={form.stock_on_hand}
              onChange={(e) => setForm({ ...form, stock_on_hand: e.target.value })}
              className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200"
            />
          </div>
          <label className="sm:col-span-2 inline-flex items-center gap-2 text-xs text-neutral-700 px-1 py-2">
            <input
              type="checkbox"
              checked={form.is_serialized}
              onChange={(e) => setForm({ ...form, is_serialized: e.target.checked })}
            />
            Serialized Hardware
          </label>
          <div className="sm:col-span-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="px-4 py-2 rounded-lg border border-neutral-200 text-neutral-700 text-xs font-medium hover:bg-neutral-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-neutral-900 text-white text-xs font-medium hover:bg-neutral-800"
            >
              Save SKU
            </button>
          </div>
        </form>
      )}

      <div className="bg-white rounded-xl border border-neutral-200/90 overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-[11px] font-medium text-neutral-400 border-b border-neutral-100 bg-[#FCFCFD]">
              <th className="px-5 py-2.5">SKU</th>
              <th className="px-4 py-2.5">Product</th>
              <th className="px-4 py-2.5">Category</th>
              <th className="px-4 py-2.5">Tracking</th>
              <th className="px-4 py-2.5 text-right">Stock</th>
              <th className="px-4 py-2.5 text-right">Tax</th>
              <th className="px-5 py-2.5 text-right">Base Price</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {products.map((p) => (
              <tr key={p.id} className="hover:bg-neutral-50/70">
                <td className="px-5 py-3 font-mono font-medium text-neutral-700">{p.sku}</td>
                <td className="px-4 py-3">
                  <div className="font-medium text-neutral-900">{p.name}</div>
                  <div className="text-[11px] text-neutral-400">{p.description}</div>
                </td>
                <td className="px-4 py-3 text-neutral-600">{p.category}</td>
                <td className="px-4 py-3">
                  {p.is_serialized ? (
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-neutral-100 text-neutral-800 text-[11px] font-medium">
                      <span className="w-1.5 h-1.5 rounded-full bg-violet-500" /> Serialized
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-neutral-200 text-neutral-600 text-[11px]">
                      Bulk ({p.unit})
                    </span>
                  )}
                </td>
                <td className="px-4 py-3 text-right font-mono text-neutral-700">{p.stock_on_hand}</td>
                <td className="px-4 py-3 text-right font-mono text-neutral-500">{p.tax_rate}%</td>
                <td className="px-5 py-3 text-right font-mono font-medium text-neutral-900 tabular-nums">
                  {formatMoney(p.base_price, currencySymbol)}
                </td>
              </tr>
            ))}
            {products.length === 0 && (
              <tr>
                <td colSpan={7} className="py-12 text-center text-neutral-400">
                  No products in catalog yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function SettingsView({ onOrgUpdated }) {
  const [org, setOrg] = useState(null);
  const [savedMsg, setSavedMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    apiRequest('/settings/organization')
      .then((r) => setOrg(r.organization))
      .catch((err) => setErrorMsg(err.message));
  }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSavedMsg('');
    try {
      const res = await apiRequest('/settings/organization', {
        method: 'PUT',
        body: JSON.stringify(org)
      });
      setOrg(res.organization);
      onOrgUpdated?.(res.organization);
      setSavedMsg('Workspace & PDF branding updated.');
      setTimeout(() => setSavedMsg(''), 3000);
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  if (!org) {
    return (
      <div className={`py-10 text-xs ${errorMsg ? 'text-rose-600' : 'text-neutral-400'}`}>
        {errorMsg || 'Loading settings...'}
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSave}
      className="max-w-2xl bg-white rounded-xl border border-neutral-200/90 p-6 space-y-5"
    >
      <div>
        <h1 className="text-lg font-semibold text-neutral-900">Workspace &amp; PDF Branding</h1>
        <p className="text-xs text-neutral-500 mt-0.5">
          Company details and formatting injected into S-Tender exported PDFs
        </p>
      </div>

      {errorMsg && (
        <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
          {errorMsg}
        </div>
      )}
      {savedMsg && (
        <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-medium">
          {savedMsg}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-[11px] font-medium text-neutral-600 mb-1">Company name</label>
          <input
            value={org.name || ''}
            onChange={(e) => setOrg({ ...org, name: e.target.value })}
            className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200 focus:border-neutral-400"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-neutral-600 mb-1">Tagline</label>
          <input
            value={org.tagline || ''}
            onChange={(e) => setOrg({ ...org, tagline: e.target.value })}
            className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200 focus:border-neutral-400"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-neutral-600 mb-1">Phone</label>
          <input
            value={org.phone || ''}
            onChange={(e) => setOrg({ ...org, phone: e.target.value })}
            className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200 focus:border-neutral-400"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-neutral-600 mb-1">
            Tax / BIN / VAT ID
          </label>
          <input
            value={org.tax_id || ''}
            onChange={(e) => setOrg({ ...org, tax_id: e.target.value })}
            className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200 focus:border-neutral-400"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-neutral-600 mb-1">
            Currency symbol
          </label>
          <input
            value={org.currency_symbol || '৳'}
            onChange={(e) => setOrg({ ...org, currency_symbol: e.target.value })}
            className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200 focus:border-neutral-400"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-neutral-600 mb-1">
            PDF accent bar
          </label>
          <input
            type="color"
            value={org.accent_color || '#111827'}
            onChange={(e) => setOrg({ ...org, accent_color: e.target.value })}
            className="w-full h-9 p-1 rounded-lg border border-neutral-200"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-[11px] font-medium text-neutral-600 mb-1">
            Office address
          </label>
          <input
            value={org.address || ''}
            onChange={(e) => setOrg({ ...org, address: e.target.value })}
            className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200 focus:border-neutral-400"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-[11px] font-medium text-neutral-600 mb-1">
            PDF footer note
          </label>
          <input
            value={org.footer_note || ''}
            onChange={(e) => setOrg({ ...org, footer_note: e.target.value })}
            className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200 focus:border-neutral-400"
          />
        </div>
      </div>

      <button
        type="submit"
        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-medium"
      >
        <Save className="w-3.5 h-3.5" /> Save settings
      </button>
    </form>
  );
}
