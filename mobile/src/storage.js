// Session + progress cache. Local progress mirrors the server shape and is
// synced (debounced) to PUT /api/me/progress when online.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system';
import { authApi, getToken, setToken } from './api';
import { safeParse, todayKey } from './utils';

export const USER_KEY = 'scienceprep_user_v1';
export const PROGRESS_KEY = 'scienceprep_progress_v1';
export const CATALOG_KEY = 'scienceprep_catalog_cache_v1';
export const UNIVERSITIES_KEY = 'scienceprep_universities_cache_v1';
export const PACKS_KEY = 'scienceprep_packs_v1';
export const STUDENT_MODE_KEY = 'scienceprep_student_mode_v1';
export const LIVE_MANIFEST_KEY = 'scienceprep_live_manifest_v1';
export const IMAGES_MANIFEST_KEY = 'scienceprep_images_manifest_v1';

export function defaultProgress() {
  return {
    completedTopics: {},        // topicId -> { at, subjectId }
    answeredQuestions: {},      // questionId -> { correct, subjectId, topicId, at }
    assignmentDone: {},         // assignmentId -> { at }
    activityDates: [],          // ['YYYY-MM-DD', ...]
    lastTopic: null,            // { subjectId, topicId, at }
    lastSubject: null,
    xp: 0,
    qotd: null,                  // { date, sid, tid, qi, chosen } for today
  };
}
function mergeProgress(base, extra) {
  if (!extra || typeof extra !== 'object') return base || defaultProgress();
  const out = { ...defaultProgress(), ...(base || {}), ...extra };
  out.completedTopics = { ...((base && base.completedTopics) || {}), ...(extra.completedTopics || {}) };
  out.answeredQuestions = { ...((base && base.answeredQuestions) || {}), ...(extra.answeredQuestions || {}) };
  out.assignmentDone = { ...((base && base.assignmentDone) || {}), ...(extra.assignmentDone || {}) };
  const dates = new Set([...((base && base.activityDates) || []), ...((extra && extra.activityDates) || [])]);
  out.activityDates = [...dates].sort();
  const bq = base && base.qotd; const eq = extra && extra.qotd;
  out.qotd = (eq && eq.date && (!bq || !bq.date || eq.date >= bq.date)) ? eq : (bq || eq || null);
  return out;
}

export async function getSavedUser() {
  try { const t = await AsyncStorage.getItem(USER_KEY); return t ? safeParse(t, null) : null; } catch (_) { return null; }
}
export async function saveUser(user) {
  try { if (user) await AsyncStorage.setItem(USER_KEY, JSON.stringify(user)); else await AsyncStorage.removeItem(USER_KEY); } catch (_) {}
}
export async function saveSession(token, user) { await setToken(token); await saveUser(user); }

export const ACCOUNTS_KEY = 'scienceprep_accounts_v1';
export async function listAccounts() {
  try { const raw = await AsyncStorage.getItem(ACCOUNTS_KEY); const arr = raw ? safeParse(raw, []) : []; return Array.isArray(arr) ? arr : []; } catch (_) { return []; }
}
export async function upsertAccount(user, token) {
  if (!user || !user.email || !token) return;
  try {
    const list = await listAccounts();
    const entry = { email: user.email, name: user.name || '', userId: user.id || null, token, user };
    const idx = list.findIndex((a) => a.email && a.email.toLowerCase() === String(user.email).toLowerCase());
    if (idx >= 0) list[idx] = entry; else list.push(entry);
    await AsyncStorage.setItem(ACCOUNTS_KEY, JSON.stringify(list.slice(-6)));
  } catch (_) {}
}
export async function forgetAccount(email) {
  try { const list = (await listAccounts()).filter((a) => a.email !== email); await AsyncStorage.setItem(ACCOUNTS_KEY, JSON.stringify(list)); } catch (_) {}
}
export async function switchStoredAccount(user, token) {
  await setToken(token);
  await saveUser(user);
  progressCache = null;
  try { await AsyncStorage.removeItem(PROGRESS_KEY); } catch (_) {}
}
export async function clearSession() {
  await setToken(null); await saveUser(null);
  try { await AsyncStorage.removeItem(PROGRESS_KEY); } catch (_) {}
}
export { getToken };

let progressCache = null;
let syncTimer = null;
export async function getProgress() {
  if (progressCache) return progressCache;
  try {
    const t = await AsyncStorage.getItem(PROGRESS_KEY);
    progressCache = t ? mergeProgress(defaultProgress(), safeParse(t, null)) : defaultProgress();
  } catch (_) { progressCache = defaultProgress(); }
  return progressCache;
}
export async function saveProgressLocal(progress) {
  progressCache = mergeProgress(progressCache || defaultProgress(), progress);
  try { await AsyncStorage.setItem(PROGRESS_KEY, JSON.stringify(progressCache)); } catch (_) {}
  return progressCache;
}
export function scheduleProgressSync() {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(async () => {
    try {
      const p = await getProgress();
      await authApi.saveProgress(p);
    } catch (_) { /* offline / logged out: local copy stays authoritative until next sync */ }
  }, 1500);
}
async function mutateProgress(fn) {
  const p = await getProgress();
  fn(p);
  // activity today on any real study action
  const tk = todayKey();
  if (!p.activityDates.includes(tk)) p.activityDates = [...p.activityDates, tk].sort();
  await saveProgressLocal(p);
  scheduleProgressSync();
  return p;
}
export async function recordAnswered(questionId, correct, subjectId, topicId) {
  if (!questionId) return getProgress();
  return mutateProgress((p) => {
    p.answeredQuestions[questionId] = { correct: !!correct, subjectId: subjectId || null, topicId: topicId || null, at: new Date().toISOString() };
    if (subjectId) p.lastSubject = subjectId;
    if (topicId) p.lastTopic = { subjectId: subjectId || null, topicId, at: new Date().toISOString() };
    p.xp = (p.xp || 0) + (correct ? 10 : 2);
  });
}
export async function recordQotd(entry) {
  if (!entry || !entry.sid || !entry.tid) return getProgress();
  return mutateProgress((p) => {
    p.qotd = { date: todayKey(), sid: entry.sid, tid: entry.tid, qi: Math.max(0, Math.floor(Number(entry.qi) || 0)), chosen: Math.max(0, Math.floor(Number(entry.chosen) || 0)) };
  });
}
export async function recordTopicComplete(subjectId, topicId, assignmentId) {
  return mutateProgress((p) => {
    if (topicId) p.completedTopics[topicId] = { at: new Date().toISOString(), subjectId: subjectId || null };
    if (assignmentId) p.assignmentDone[assignmentId] = { at: new Date().toISOString() };
    p.lastTopic = { subjectId: subjectId || null, topicId, at: new Date().toISOString() };
    if (subjectId) p.lastSubject = subjectId;
  });
}
export async function recordAssignmentDone(assignmentId) {
  if (!assignmentId) return getProgress();
  return mutateProgress((p) => { p.assignmentDone[assignmentId] = { at: new Date().toISOString() }; });
}
export async function recordActivity() {
  return mutateProgress(() => {});
}
export async function fetchAndCacheProgress() {
  try {
    const server = await authApi.getProgress();
    const data = (server && server.progress) || server;
    if (data && typeof data === 'object') {
      const local = await getProgress();
      const merged = mergeProgress(local, data);
      progressCache = merged;
      await AsyncStorage.setItem(PROGRESS_KEY, JSON.stringify(merged)).catch(() => {});
      return merged;
    }
  } catch (_) {}
  return getProgress();
}
const CATALOG_FILE = `${FileSystem.documentDirectory || ''}catalog-cache.json`;
export async function getCachedCatalog() {
  try {
    const info = await FileSystem.getInfoAsync(CATALOG_FILE);
    if (info && info.exists) {
      const txt = await FileSystem.readAsync(CATALOG_FILE);
      const data = safeParse(txt, null);
      if (data && data.subjects) return data;
    }
  } catch (_) {}
  try {
    const t = await AsyncStorage.getItem(CATALOG_KEY);
    const legacy = t ? safeParse(t, null) : null;
    if (legacy && legacy.subjects) return legacy;
  } catch (_) {}
  try {
    const bundled = require('../assets/catalog.json');
    if (bundled && bundled.subjects) return bundled;
  } catch (_) {}
  return null;
}
export async function saveCachedCatalog(catalog) {
  try { await FileSystem.writeAsync(CATALOG_FILE, JSON.stringify(catalog)); return; } catch (_) {}
  try { await AsyncStorage.setItem(CATALOG_KEY, JSON.stringify(catalog)); } catch (_) {}
}
export async function getCachedUniversities() {
  try { const t = await AsyncStorage.getItem(UNIVERSITIES_KEY); return t ? safeParse(t, null) : null; } catch (_) { return null; }
}
export async function saveCachedUniversities(list) {
  try { await AsyncStorage.setItem(UNIVERSITIES_KEY, JSON.stringify(list)); } catch (_) {}
}
export async function getCachedJson(key) {
  try { const t = await AsyncStorage.getItem(key); return t ? safeParse(t, null) : null; } catch (_) { return null; }
}
export async function saveCachedJson(key, value) {
  try { await AsyncStorage.setItem(key, JSON.stringify(value)); } catch (_) {}
}
export async function getPacksMeta() {
  try { const t = await AsyncStorage.getItem(PACKS_KEY); return t ? safeParse(t, {}) : {}; } catch (_) { return {}; }
}
export async function savePacksMeta(meta) {
  try { await AsyncStorage.setItem(PACKS_KEY, JSON.stringify(meta || {})); } catch (_) {}
}
export async function getStudentMode() {
  try { return (await AsyncStorage.getItem(STUDENT_MODE_KEY)) === '1'; } catch (_) { return false; }
}
export async function setStudentMode(on) {
  try { await AsyncStorage.setItem(STUDENT_MODE_KEY, on ? '1' : '0'); } catch (_) {}
}
export function subjectProgress(progress, subject, catalogSubject) {
  const topics = (catalogSubject && catalogSubject.topics) || [];
  if (!topics.length) return { done: 0, total: 0, pct: 0 };
  const done = topics.filter((t) => progress && progress.completedTopics && progress.completedTopics[t.id]).length;
  return { done, total: topics.length, pct: Math.round((done / topics.length) * 100) };
}
