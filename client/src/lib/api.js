const TOKEN_KEY = 'tenderflow_token';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function apiRequest(path, options = {}) {
  const token = getToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`/api${path}`, {
    ...options,
    headers
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.details = data.details;
    throw err;
  }
  return data;
}

export function getDocumentPdfUrl(docId, { manifest = true, hidePrices = false, download = false } = {}) {
  const token = getToken();
  const params = new URLSearchParams({
    manifest: manifest ? '1' : '0',
    hidePrices: hidePrices ? '1' : '0',
    download: download ? '1' : '0',
    token: token || ''
  });
  return `/api/documents/${docId}/pdf?${params.toString()}`;
}

export function formatMoney(value, symbol = '৳') {
  const n = Number(value || 0);
  return `${symbol} ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
