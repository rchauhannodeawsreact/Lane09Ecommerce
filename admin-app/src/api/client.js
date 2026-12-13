const TOKEN_KEY = 'ln_admin_token';
const REFRESH_KEY = 'ln_admin_refresh';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function getRefreshToken() {
  return localStorage.getItem(REFRESH_KEY) || '';
}

export function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function setRefreshToken(token) {
  if (token) localStorage.setItem(REFRESH_KEY, token);
  else localStorage.removeItem(REFRESH_KEY);
}

/** Persist full auth response (access + refresh). */
export function setAuthTokens(data) {
  if (!data) return;
  setToken(data.accessToken || data.token || '');
  if (data.refreshToken) setRefreshToken(data.refreshToken);
}

export function clearAuthTokens() {
  setToken('');
  setRefreshToken('');
}

let refreshPromise = null;

async function rotateTokens() {
  const rt = getRefreshToken();
  if (!rt) return null;
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: rt }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        clearAuthTokens();
        const err = new Error(data.error || 'Session expired');
        err.status = res.status;
        err.code = data.code;
        throw err;
      }
      setAuthTokens(data);
      return data;
    })().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

export async function api(path, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let res = await fetch(path, { ...options, headers });
  let data = await res.json().catch(() => ({}));

  // Silent refresh once on 401 (except for auth endpoints)
  if (
    res.status === 401 &&
    !path.includes('/api/auth/login') &&
    !path.includes('/api/auth/refresh') &&
    !path.includes('/api/auth/signup') &&
    getRefreshToken() &&
    !options._retried
  ) {
    try {
      await rotateTokens();
      return api(path, { ...options, _retried: true });
    } catch {
      /* fall through with original 401 */
    }
  }

  if (!res.ok) {
    const err = new Error(data.error || res.statusText || 'Request failed');
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const authApi = {
  login: (email, password) =>
    api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  refresh: (refreshToken) =>
    api('/api/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken: refreshToken || getRefreshToken() }),
    }),
  me: () => api('/api/auth/me'),
  logout: () =>
    api('/api/auth/logout', {
      method: 'POST',
      body: JSON.stringify({ refreshToken: getRefreshToken() || undefined }),
    }),
  logoutAll: () => api('/api/auth/logout-all', { method: 'POST', body: '{}' }),
  sessions: () => api('/api/auth/sessions'),
};

export const adminApi = {
  dashboard: () => api('/api/admin/dashboard'),
  users: (role) => api(`/api/admin/users${role ? `?role=${role}` : ''}`),
  patchUser: (id, body) =>
    api(`/api/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  vendors: (status) =>
    api(`/api/admin/vendors${status ? `?status=${status}` : ''}`),
  vendor: (id) => api(`/api/admin/vendors/${id}`),
  createVendor: (body) =>
    api('/api/admin/vendors', { method: 'POST', body: JSON.stringify(body) }),
  patchVendor: (id, body) =>
    api(`/api/admin/vendors/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  products: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return api(`/api/admin/products${q ? `?${q}` : ''}`);
  },
  createProduct: (body) =>
    api('/api/admin/products', { method: 'POST', body: JSON.stringify(body) }),
  patchProduct: (id, body) =>
    api(`/api/admin/products/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteProduct: (id) => api(`/api/admin/products/${id}`, { method: 'DELETE' }),
  orders: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return api(`/api/admin/orders${q ? `?${q}` : ''}`);
  },
  order: (id) => api(`/api/admin/orders/${id}`),
  patchOrder: (id, body) =>
    api(`/api/admin/orders/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  categories: () => api('/api/admin/categories'),
  createCategory: (body) =>
    api('/api/admin/categories', { method: 'POST', body: JSON.stringify(body) }),
  patchCategory: (id, body) =>
    api(`/api/admin/categories/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteCategory: (id) => api(`/api/admin/categories/${id}`, { method: 'DELETE' }),
  settings: () => api('/api/admin/settings'),
  patchSettings: (body) =>
    api('/api/admin/settings', { method: 'PATCH', body: JSON.stringify(body) }),
  payouts: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return api(`/api/admin/payouts${q ? `?${q}` : ''}`);
  },
  payoutsSummary: () => api('/api/admin/payouts/summary'),
  vendorBalance: (id) => api(`/api/admin/vendors/${id}/balance`),
  createPayout: (body) =>
    api('/api/admin/payouts', { method: 'POST', body: JSON.stringify(body) }),
  patchPayout: (id, body) =>
    api(`/api/admin/payouts/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  disbursePayout: (id, body = {}) =>
    api(`/api/admin/payouts/${id}/disburse`, { method: 'POST', body: JSON.stringify(body) }),
  razorpayxStatus: () => api('/api/payouts/razorpayx/status'),
  syncPayout: (id) =>
    api(`/api/payouts/razorpayx/sync/${id}`, { method: 'POST', body: '{}' }),
};

export const vendorApi = {
  register: (body) =>
    api('/api/vendors/register', { method: 'POST', body: JSON.stringify(body) }),
  apply: (body) =>
    api('/api/vendors/apply', { method: 'POST', body: JSON.stringify(body) }),
  onboarding: () => api('/api/vendors/me/onboarding'),
  saveOnboarding: (body) =>
    api('/api/vendors/me/onboarding', { method: 'PATCH', body: JSON.stringify(body) }),
  submitOnboarding: () =>
    api('/api/vendors/me/onboarding/submit', { method: 'POST', body: '{}' }),
  dashboard: () => api('/api/vendors/me/dashboard'),
  products: () => api('/api/vendors/me/products'),
  createProduct: (body) =>
    api('/api/vendors/me/products', { method: 'POST', body: JSON.stringify(body) }),
  patchProduct: (id, body) =>
    api(`/api/vendors/me/products/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  orders: () => api('/api/vendors/me/orders'),
  profile: () => api('/api/vendors/me/profile'),
  patchProfile: (body) =>
    api('/api/vendors/me/profile', { method: 'PATCH', body: JSON.stringify(body) }),
  balance: () => api('/api/vendors/me/balance'),
  payouts: () => api('/api/vendors/me/payouts'),
  requestPayout: (body) =>
    api('/api/vendors/me/payouts', { method: 'POST', body: JSON.stringify(body || {}) }),
};
