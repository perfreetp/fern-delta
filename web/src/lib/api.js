// API 客户端：token 存 localStorage（同步可读），队列与内容缓存走 IndexedDB。
const TOKEN_KEY = 'mg_token';
const USER_KEY = 'mg_user';

export const authStorage = {
  getToken: () => localStorage.getItem(TOKEN_KEY),
  getUser() {
    try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch { return null; }
  },
  setAuth(token, user) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  },
  clear() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  },
};

export class ApiError extends Error {
  constructor(status, message, data) {
    super(message);
    this.status = status;
    this.data = data || {};
  }
}

async function request(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const token = authStorage.getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(path, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch (e) {
    throw new ApiError(0, '网络不可达，改动已保留在本地队列', { network: true, cause: String(e) });
  }

  let data = null;
  try { data = await res.json(); } catch { /* 非 JSON */ }

  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/api/auth/')) {
      authStorage.clear();
      window.dispatchEvent(new CustomEvent('mg:unauthorized'));
    }
    throw new ApiError(res.status, data?.error || `请求失败（${res.status}）`, data);
  }
  return data;
}

function qs(params) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== undefined && v !== null && v !== '' && v !== 'all') sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

export const api = {
  login: (username, password) => request('/api/auth/login', { method: 'POST', body: { username, password } }),
  logout: () => request('/api/auth/logout', { method: 'POST', body: {} }).catch(() => {}),
  me: () => request('/api/auth/me'),
  langs: () => request('/api/langs'),
  halls: () => request('/api/halls'),
  points: () => request('/api/points'),
  content: (pointId, lang) => request(`/api/content/${encodeURIComponent(pointId)}/${encodeURIComponent(lang)}`),
  syncOps: (ops) => request('/api/sync/ops', { method: 'POST', body: { ops } }),
  reviewList: (params) => request(`/api/review/requests${qs(params)}`),
  reviewDetail: (id) => request(`/api/review/requests/${encodeURIComponent(id)}`),
  publish: (id) => request(`/api/review/requests/${encodeURIComponent(id)}/publish`, { method: 'POST', body: {} }),
  reject: (id, note) => request(`/api/review/requests/${encodeURIComponent(id)}/reject`, { method: 'POST', body: { note } }),
  myRequests: () => request('/api/my/requests'),
  stats: () => request('/api/stats'),
};
