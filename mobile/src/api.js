// Fetch wrapper (no axios, per spec) — token from AsyncStorage, configurable base URL.
// Offline failures are typed (err.isOffline) so screens can fall back to packs/cache.
import AsyncStorage from '@react-native-async-storage/async-storage';

export const DEFAULT_BASE_URL = 'https://4180-agrguryuonps6onean4w2vayai.instabox.tech';
export const DEV_BASE_URL = 'http://10.0.2.2:4180';
export const SERVER_URL_KEY = 'scienceprep_server_url';
export const TOKEN_KEY = 'scienceprep_token';

let cachedBase = null;
export function normalizeBase(url) {
  return String(url || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
}
export async function getBaseUrl() {
  if (cachedBase) return cachedBase;
  try {
    const saved = await AsyncStorage.getItem(SERVER_URL_KEY);
    cachedBase = normalizeBase(saved || DEFAULT_BASE_URL);
  } catch (_) { cachedBase = DEFAULT_BASE_URL; }
  return cachedBase;
}
export async function setBaseUrl(url) {
  cachedBase = normalizeBase(url || DEFAULT_BASE_URL);
  try { await AsyncStorage.setItem(SERVER_URL_KEY, cachedBase); } catch (_) {}
  return cachedBase;
}
export function peekBaseUrl() { return cachedBase || DEFAULT_BASE_URL; }

export async function getToken() {
  try { return await AsyncStorage.getItem(TOKEN_KEY); } catch (_) { return null; }
}
export async function setToken(token) {
  try { if (token) await AsyncStorage.setItem(TOKEN_KEY, token); else await AsyncStorage.removeItem(TOKEN_KEY); } catch (_) {}
}

export class ApiError extends Error {
  constructor(message, opts = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = opts.status || 0;
    this.code = opts.code || null;
    this.isOffline = !!opts.isOffline;
    this.data = opts.data || null;
    this.eligibleAt = opts.data && opts.data.eligibleAt ? opts.data.eligibleAt : null;
  }
}

function parseBody(text) {
  if (!text) return null;
  try { return JSON.parse(text); } catch (_) { return text; }
}
function unwrap(body) {
  if (body && typeof body === 'object' && !Array.isArray(body) && body.data && typeof body.data === 'object' && (body.token == null && body.user == null)) {
    // Tolerate {data:{...}} envelopes without breaking the flat contract shapes.
    if (body.data.token || body.data.user || body.data.subjects || body.data.questions || body.data.thread) return body.data;
  }
  return body;
}

export async function request(method, path, body, opts = {}) {
  const base = await getBaseUrl();
  const token = opts.token || (await getToken());
  const url = path.startsWith('http') ? path : `${base}${path.startsWith('/') ? '' : '/'}${path}`;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutMs = opts.timeout || 30000;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body != null ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(opts.headers || {}),
      },
      body: body != null ? JSON.stringify(body) : undefined,
      signal: controller ? controller.signal : undefined,
    });
  } catch (err) {
    if (timer) clearTimeout(timer);
    const aborted = err && (err.name === 'AbortError');
    throw new ApiError(aborted ? 'Request timed out. Check your connection and try again.' : 'You appear to be offline.', {
      isOffline: !aborted, code: aborted ? 'TIMEOUT' : 'OFFLINE',
    });
  }
  if (timer) clearTimeout(timer);
  const text = await res.text().catch(() => '');
  const parsed = parseBody(text);
  if (!res.ok) {
    const data = parsed && typeof parsed === 'object' ? parsed : null;
    const msg = (data && (data.error || data.message || data.msg)) || text || `Request failed (${res.status})`;
    const msgStr = typeof msg === 'string' ? msg : (msg.message || 'Request failed');
    throw new ApiError(msgStr, { status: res.status, data, code: data && (data.code || (data.error && data.error.code)) });
  }
  return unwrap(parsed);
}

export function assetUrl(pathOrUrl) {
  if (!pathOrUrl) return '';
  if (/^https?:\/\//i.test(pathOrUrl) || pathOrUrl.startsWith('file://')) return pathOrUrl;
  return `${peekBaseUrl()}/${String(pathOrUrl).replace(/^\/+/, '')}`;
}
export async function assetUrlAsync(pathOrUrl) { await getBaseUrl(); return assetUrl(pathOrUrl); }
export function videoUrl(topicId, live) {
  return assetUrl(`assets/videos/${encodeURIComponent(topicId)}${live ? '-live' : ''}.mp4`);
}
export function posterUrl(topicId) { return assetUrl(`assets/videos/${encodeURIComponent(topicId)}.jpg`); }

const qs = (params) => {
  const parts = Object.entries(params || {}).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
  return parts.length ? `?${parts.join('&')}` : '';
};

export const api = {
  get: (p, o) => request('GET', p, undefined, o),
  post: (p, b, o) => request('POST', p, b || {}, o),
  put: (p, b, o) => request('PUT', p, b || {}, o),
};

// Endpoint helpers mirroring the SciencePrep server contract exactly.
export const authApi = {
  signup: (name, email, password) => api.post('/api/auth/signup', { name, email, password }),
  login: (email, password) => api.post('/api/auth/login', { email, password }),
  me: () => api.get('/api/me'),
  updateProfile: (profile) => api.put('/api/me/profile', profile),
  getProgress: () => api.get('/api/me/progress'),
  saveProgress: (progress) => api.put('/api/me/progress', progress),
  presence: () => api.post('/api/me/presence', {}),
};
export const catalogApi = {
  catalog: () => api.get('/api/catalog'),
  universities: async () => {
    await getBaseUrl();
    return request('GET', assetUrl('/assets/data/universities.json'), undefined, { timeout: 20000 });
  },
  liveManifest: async () => {
    await getBaseUrl();
    return request('GET', assetUrl('/assets/videos/live-manifest.json'), undefined, { timeout: 20000 });
  },
  imagesManifest: async () => {
    await getBaseUrl();
    return request('GET', assetUrl('/assets/images/manifest.json'), undefined, { timeout: 20000 });
  },
};
export const offlineApi = {
  catalog: () => api.get('/api/offline/catalog'),
  questions: (subjectId, topicId) => api.get(`/api/offline/questions${qs({ subjectId, topicId })}`),
};
export const practiceApi = {
  queue: (subjectId, topicId, count) => api.get(`/api/me/practice/queue${qs({ subjectId, topicId, count })}`),
};
export const chatApi = {
  teachers: () => api.get('/api/teachers'),
  createThread: (payload) => api.post('/api/chat/threads', payload),
  threads: () => api.get('/api/chat/threads'),
  thread: (id) => api.get(`/api/chat/threads/${encodeURIComponent(id)}`),
  send: (id, payload) => api.post(`/api/chat/threads/${encodeURIComponent(id)}/messages`, payload),
  aiModels: () => api.get('/api/me/ai-models'),
  aiReply: (id, payload) => api.post(`/api/chat/threads/${encodeURIComponent(id)}/ai-reply`, payload),
};
export const meApi = {
  notifications: () => api.get('/api/me/notifications'),
  markNotificationsRead: () => api.post('/api/me/notifications/read', { all: true }),
  pushToken: (token, platform) => api.post('/api/me/push-token', { token, platform }),
  transcribe: (audio) => api.post('/api/me/transcribe', { audio }),
  speak: (text) => api.post('/api/me/speak', { text }),
  suggestion: (kind, message) => api.post('/api/me/suggestions', { kind, message }),
  upgradeRequest: (reason) => api.post('/api/me/upgrade-request', { reason }),
  classes: () => api.get('/api/me/classes'),
  joinClass: (code) => api.post('/api/me/classes/join', { code }),
  assignments: () => api.get('/api/me/assignments'),
};
export default api;
