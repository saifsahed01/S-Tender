import React, { useEffect, useState } from 'react';
import { Building2, Mail, Phone, Plus, Search } from 'lucide-react';
import { apiRequest, formatMoney } from '../lib/api';
import { StatusBadge } from './Badge';

export default function ClientsView({ currencySymbol = '৳' }) {
  const [clients, setClients] = useState([]);
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [form, setForm] = useState({
    name: '',
    client_code: '',
    parent_client_id: '',
    client_type: 'ENTERPRISE',
    industry: '',
    tax_id: '',
    payment_terms: 'Net 30',
    credit_limit: 500000,
    billing_address: '',
    shipping_address: '',
    contact_name: '',
    contact_email: '',
    contact_phone: ''
  });

  const loadClients = async () => {
    try {
      const qs = search ? `?search=${encodeURIComponent(search)}` : '';
      const res = await apiRequest(`/clients${qs}`);
      setClients(res.clients || []);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  useEffect(() => {
    loadClients();
  }, [search]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFeedback({ type: '', text: '' });
    try {
      await apiRequest('/clients', {
        method: 'POST',
        body: JSON.stringify({
          name: form.name,
          client_code: form.client_code || undefined,
          parent_client_id: form.parent_client_id ? Number(form.parent_client_id) : null,
          client_type: form.client_type,
          industry: form.industry,
          tax_id: form.tax_id,
          payment_terms: form.payment_terms,
          credit_limit: Number(form.credit_limit || 0),
          billing_address: form.billing_address,
          shipping_address: form.shipping_address,
          contacts: form.contact_name
            ? [
                {
                  full_name: form.contact_name,
                  email: form.contact_email,
                  phone: form.contact_phone,
                  is_primary: true
                }
              ]
            : []
        })
      });
      setShowForm(false);
      setForm({
        name: '',
        client_code: '',
        parent_client_id: '',
        client_type: 'ENTERPRISE',
        industry: '',
        tax_id: '',
        payment_terms: 'Net 30',
        credit_limit: 500000,
        billing_address: '',
        shipping_address: '',
        contact_name: '',
        contact_email: '',
        contact_phone: ''
      });
      setFeedback({ type: 'success', text: 'Client account created.' });
      loadClients();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-neutral-900">Client Master</h1>
          <p className="text-xs text-neutral-500 mt-0.5">
            Hierarchical organization accounts, contacts, payment terms, and credit limits
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search client, code, tax ID..."
              className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-neutral-200 bg-white w-56 focus:border-neutral-400"
            />
          </div>
          <button
            onClick={() => setShowForm(!showForm)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-medium"
          >
            <Plus className="w-3.5 h-3.5" /> Add client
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

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="p-5 rounded-xl bg-white border border-neutral-200 grid grid-cols-1 md:grid-cols-3 gap-3 items-end"
        >
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Organization name *</label>
            <input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Organization / Client Name"
              className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Client code (optional)</label>
            <input
              value={form.client_code}
              onChange={(e) => setForm({ ...form, client_code: e.target.value })}
              placeholder="Auto-generated if blank"
              className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-neutral-200"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Parent organization</label>
            <select
              value={form.parent_client_id}
              onChange={(e) => setForm({ ...form, parent_client_id: e.target.value })}
              className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200 bg-white"
            >
              <option value="">No Parent (Top-Level Organization)</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  Parent: {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Client type</label>
            <select
              value={form.client_type}
              onChange={(e) => setForm({ ...form, client_type: e.target.value })}
              className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200 bg-white"
            >
              <option value="ENTERPRISE">ENTERPRISE</option>
              <option value="GOVERNMENT">GOVERNMENT</option>
              <option value="SUBSIDIARY">SUBSIDIARY</option>
              <option value="SMB">SMB</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Payment terms</label>
            <input
              value={form.payment_terms}
              onChange={(e) => setForm({ ...form, payment_terms: e.target.value })}
              placeholder="e.g. Net 30"
              className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Credit limit</label>
            <input
              type="number"
              min="0"
              step="any"
              value={form.credit_limit}
              onChange={(e) => setForm({ ...form, credit_limit: e.target.value })}
              placeholder="Credit Limit"
              className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">TIN / BIN / GST ID</label>
            <input
              value={form.tax_id}
              onChange={(e) => setForm({ ...form, tax_id: e.target.value })}
              placeholder="TIN / BIN / GST ID"
              className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Billing address</label>
            <input
              value={form.billing_address}
              onChange={(e) => setForm({ ...form, billing_address: e.target.value })}
              placeholder="Billing Address"
              className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Shipping address</label>
            <input
              value={form.shipping_address}
              onChange={(e) => setForm({ ...form, shipping_address: e.target.value })}
              placeholder="Delivery / Shipping Address"
              className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Primary contact name</label>
            <input
              value={form.contact_name}
              onChange={(e) => setForm({ ...form, contact_name: e.target.value })}
              placeholder="Primary Contact Name"
              className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Contact email</label>
            <input
              type="email"
              value={form.contact_email}
              onChange={(e) => setForm({ ...form, contact_email: e.target.value })}
              placeholder="Contact Email"
              className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-500 mb-1">Contact phone</label>
            <input
              value={form.contact_phone}
              onChange={(e) => setForm({ ...form, contact_phone: e.target.value })}
              placeholder="Contact Phone"
              className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200"
            />
          </div>
          <div className="md:col-span-3 flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 rounded-lg border border-neutral-200 text-neutral-700 text-xs font-medium hover:bg-neutral-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-neutral-900 text-white text-xs font-medium hover:bg-neutral-800"
            >
              Save client
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {clients.map((c) => (
          <div key={c.id} className="bg-white rounded-xl border border-neutral-200/90 overflow-hidden">
            <div className="p-4 flex items-start justify-between gap-3 border-b border-neutral-100">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] font-medium text-neutral-500">
                    {c.client_code}
                  </span>
                  <span className="text-[11px] text-neutral-400">· {c.client_type}</span>
                  <StatusBadge status={c.status} />
                </div>
                <h3 className="text-sm font-semibold text-neutral-900 mt-1 flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-neutral-400" />
                  {c.name}
                </h3>
                {c.parent_client_name && (
                  <p className="text-[11px] text-neutral-500 mt-0.5">
                    ↳ Subsidiary of {c.parent_client_name}
                  </p>
                )}
              </div>
              <div className="text-right text-xs">
                <div className="text-[11px] text-neutral-400">Credit limit</div>
                <div className="font-mono font-semibold text-neutral-900 tabular-nums">
                  {formatMoney(c.credit_limit, currencySymbol)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 divide-x divide-neutral-100 border-b border-neutral-100 bg-[#FCFCFD] text-xs">
              <div className="px-4 py-2.5">
                <span className="text-[11px] text-neutral-400 block">Payment terms</span>
                <span className="font-medium text-neutral-800">{c.payment_terms}</span>
              </div>
              <div className="px-4 py-2.5">
                <span className="text-[11px] text-neutral-400 block">Tax ID</span>
                <span className="font-mono text-neutral-800">{c.tax_id || '—'}</span>
              </div>
            </div>

            <div className="p-4 space-y-2 text-xs">
              <div className="text-neutral-500 truncate">
                <span className="text-neutral-400">Billing:</span> {c.billing_address || '—'}
              </div>

              {c.contacts?.length > 0 && (
                <div className="pt-1 space-y-1">
                  {c.contacts.map((ct) => (
                    <div
                      key={ct.id}
                      className="flex flex-wrap items-center justify-between text-[11px] text-neutral-600 py-1 border-t border-neutral-100 first:border-t-0"
                    >
                      <span className="font-medium text-neutral-800">
                        {ct.full_name} {ct.designation ? `· ${ct.designation}` : ''}
                      </span>
                      <span className="flex items-center gap-3 text-neutral-400">
                        {ct.email && (
                          <span className="inline-flex items-center gap-1">
                            <Mail className="w-3 h-3" /> {ct.email}
                          </span>
                        )}
                        {ct.phone && (
                          <span className="inline-flex items-center gap-1">
                            <Phone className="w-3 h-3" /> {ct.phone}
                          </span>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
        {clients.length === 0 && (
          <div className="md:col-span-2 bg-white rounded-xl border border-neutral-200/90 py-12 text-center text-xs text-neutral-400">
            No clients found. Add a client account to get started.
          </div>
        )}
      </div>
    </div>
  );
}
