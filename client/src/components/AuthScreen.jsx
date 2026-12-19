import React, { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { apiRequest, setToken } from '../lib/api';

export default function AuthScreen({ onAuthenticated }) {
  const [mode, setMode] = useState('login');
  const [organizationName, setOrganizationName] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('admin@tenderflow.io');
  const [password, setPassword] = useState('admin123');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/auth/login' : '/auth/register';
      const body =
        mode === 'login'
          ? { email, password }
          : { organization_name: organizationName, full_name: fullName, email, password };
      const res = await apiRequest(endpoint, { method: 'POST', body: JSON.stringify(body) });
      setToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const quickDemoLogin = async (demoEmail, demoPassword) => {
    setEmail(demoEmail);
    setPassword(demoPassword);
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: demoEmail, password: demoPassword })
      });
      setToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setError('');
    if (nextMode === 'register') {
      if (email === 'admin@tenderflow.io' && password === 'admin123') {
        setEmail('');
        setPassword('');
      }
    } else if (!email && !password) {
      setEmail('admin@tenderflow.io');
      setPassword('admin123');
    }
  };

  return (
    <div className="min-h-screen bg-[#FAFAFA] flex items-center justify-center p-4">
      <div className="w-full max-w-[380px] bg-white rounded-2xl border border-neutral-200/90 p-7 space-y-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-neutral-950 text-white flex items-center justify-center font-bold text-[11px] tracking-tighter">
              S·T
            </div>
            <span className="text-sm font-semibold tracking-tight text-neutral-900">S-Tender</span>
            <span className="text-[11px] text-neutral-400 ml-auto">Sprint 3</span>
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-neutral-900 pt-1">
            {mode === 'login' ? 'Sign in to workspace' : 'Create a workspace'}
          </h1>
          <p className="text-xs text-neutral-500">
            Automated tender management, POS &amp; tri-document engine.
          </p>
        </div>

        <div className="flex border-b border-neutral-200 text-xs font-medium">
          <button
            type="button"
            onClick={() => switchMode('login')}
            className={`pb-2.5 mr-6 border-b-2 -mb-px transition ${
              mode === 'login'
                ? 'border-neutral-900 text-neutral-900'
                : 'border-transparent text-neutral-400 hover:text-neutral-700'
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => switchMode('register')}
            className={`pb-2.5 border-b-2 -mb-px transition ${
              mode === 'register'
                ? 'border-neutral-900 text-neutral-900'
                : 'border-transparent text-neutral-400 hover:text-neutral-700'
            }`}
          >
            New workspace
          </button>
        </div>

        {error && (
          <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === 'register' && (
            <>
              <div>
                <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                  Company name
                </label>
                <input
                  required
                  value={organizationName}
                  onChange={(e) => setOrganizationName(e.target.value)}
                  placeholder="Acme Engineering Ltd."
                  className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200 focus:border-neutral-400 bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-neutral-600 mb-1">
                  Full name
                </label>
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Tanvir Rahman"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200 focus:border-neutral-400 bg-white"
                />
              </div>
            </>
          )}
          <div>
            <label className="block text-[11px] font-medium text-neutral-600 mb-1">Email</label>
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200 focus:border-neutral-400 bg-white"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-neutral-600 mb-1">Password</label>
            <input
              required
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-neutral-200 focus:border-neutral-400 bg-white"
            />
          </div>
          <button
            disabled={loading}
            type="submit"
            className="w-full py-2.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-white text-xs font-medium flex items-center justify-center gap-1.5 transition"
          >
            {loading ? 'Authenticating...' : mode === 'login' ? 'Continue' : 'Create workspace'}
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </form>

        <div className="pt-4 border-t border-neutral-100 space-y-2">
          <div className="text-[11px] text-neutral-400">Quick demo access</div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => quickDemoLogin('admin@tenderflow.io', 'admin123')}
              className="px-3 py-1.5 rounded-lg border border-neutral-200 hover:bg-neutral-50 text-xs font-medium text-neutral-700 transition"
            >
              Demo Admin
            </button>
            <button
              type="button"
              onClick={() => quickDemoLogin('sales@tenderflow.io', 'sales123')}
              className="px-3 py-1.5 rounded-lg border border-neutral-200 hover:bg-neutral-50 text-xs font-medium text-neutral-700 transition"
            >
              Demo Sales
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
