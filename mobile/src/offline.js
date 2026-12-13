// Offline packs: questions JSON, videos (mp4+poster+live), labs + fonts.
// Local-first reads everywhere. Layout under documentDirectory/scienceprep-offline/:
//   questions/<subjectId>.json
//   videos/<topicId>.mp4 | <topicId>-live.mp4 | <topicId>.jpg
//   labs/<slug>.html          (may reference ../fonts/... relative paths)
//   fonts/<file>.woff2
//   images/<name>             (cached pictures when downloaded with videos/all packs)
import * as FileSystem from 'expo-file-system';
import { assetUrl, getBaseUrl, offlineApi, posterUrl, videoUrl } from './api';
import { getPacksMeta, savePacksMeta, getProgress, CATALOG_KEY } from './storage';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { hashSeed, mulberry32, safeParse } from './utils';

export const OFFLINE_ROOT = `${FileSystem.documentDirectory || ''}scienceprep-offline/`;
export const DIRS = {
  questions: `${OFFLINE_ROOT}questions/`,
  videos: `${OFFLINE_ROOT}videos/`,
  labs: `${OFFLINE_ROOT}labs/`,
  fonts: `${OFFLINE_ROOT}fonts/`,
  images: `${OFFLINE_ROOT}images/`,
};

export async function ensureDirs() {
  for (const d of Object.values(DIRS)) {
    try { await FileSystem.makeDirectoryAsync(d, { intermediates: true }); } catch (_) {}
  }
}
export async function fileInfo(uri) {
  if (!uri) return null;
  try { const i = await FileSystem.getInfoAsync(uri); return i && i.exists ? i : null; } catch (_) { return null; }
}
export async function localVideoUri(topicId, live) {
  const uri = `${DIRS.videos}${encodeURIComponent(topicId)}${live ? '-live' : ''}.mp4`;
  return (await fileInfo(uri)) ? uri : null;
}
export async function localPosterUri(topicId) {
  const uri = `${DIRS.videos}${encodeURIComponent(topicId)}.jpg`;
  return (await fileInfo(uri)) ? uri : null;
}
export async function localLabUri(slug) {
  const uri = `${DIRS.labs}${encodeURIComponent(slug)}.html`;
  return (await fileInfo(uri)) ? uri : null;
}
export function localQuestionsPath(subjectId) { return `${DIRS.questions}${encodeURIComponent(subjectId)}.json`; }
export async function loadLocalQuestionsFile(subjectId) {
  try {
    const uri = localQuestionsPath(subjectId);
    if (!(await fileInfo(uri))) return null;
    const text = await FileSystem.readAsStringAsync(uri);
    const parsed = safeParse(text, null);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && Array.isArray(parsed.questions)) return parsed.questions;
    return null;
  } catch (_) { return null; }
}

export async function getOfflineCatalogCached() {
  try { const t = await AsyncStorage.getItem('scienceprep_offline_catalog_v1'); return t ? safeParse(t, null) : null; } catch (_) { return null; }
}
async function saveOfflineCatalogCached(c) {
  try { await AsyncStorage.setItem('scienceprep_offline_catalog_v1', JSON.stringify(c)); } catch (_) {}
}
export async function fetchOfflineCatalog(force) {
  if (!force) {
    try {
      const fresh = await offlineApi.catalog();
      if (fresh) { await saveOfflineCatalogCached(fresh); return fresh; }
    } catch (_) {}
  } else {
    const fresh = await offlineApi.catalog();
    await saveOfflineCatalogCached(fresh);
    return fresh;
  }
  return getOfflineCatalogCached();
}

async function downloadFile(url, dest, onFileProgress) {
  await FileSystem.makeDirectoryAsync(dest.slice(0, dest.lastIndexOf('/') + 1), { intermediates: true }).catch(() => {});
  const task = FileSystem.createDownloadResumable(url, dest, {}, (p) => {
    const total = p.totalBytesExpectedToWrite || 0;
    const written = p.totalBytesWrittenToSend || 0;
    onFileProgress && onFileProgress(total ? written / total : 0, written, total);
  });
  const res = await task.downloadAsync();
  if (!res || !res.uri) throw new Error(`Download failed: ${dest}`);
  return res.uri;
}
function baseName(p) { return String(p || '').split('/').filter(Boolean).pop() || 'file'; }
function fontDest(file) {
  return `${DIRS.fonts}${decodeURIComponent(baseName(file))}`;
}
function labDest(slug) { return `${DIRS.labs}${encodeURIComponent(slug)}.html`; }

async function recordPack(key, meta) {
  const all = await getPacksMeta();
  all[key] = { ...meta, downloadedAt: new Date().toISOString() };
  await savePacksMeta(all);
  return all[key];
}
async function removePackMeta(key) {
  const all = await getPacksMeta();
  delete all[key];
  await savePacksMeta(all);
}
async function dirSize(uri) {
  try {
    const names = await FileSystem.readDirectoryAsync(uri);
    let total = 0;
    for (const n of names) {
      const info = await FileSystem.getInfoAsync(`${uri}${n}`);
      if (info && info.exists && !info.isDirectory) total += info.size || 0;
    }
    return total;
  } catch (_) { return 0; }
}
async function deleteIfExists(uri) {
  try { const i = await FileSystem.getInfoAsync(uri); if (i && i.exists) await FileSystem.deleteAsync(uri, { idempotent: true }); } catch (_) {}
}

// ---------- sizes shown before download ----------
export function packSizes(catalog) {
  const videos = (catalog && catalog.videos) || [];
  const labs = (catalog && catalog.labs) || [];
  const fonts = (catalog && catalog.fonts) || [];
  const subjects = (catalog && catalog.subjects) || [];
  const videoBytes = videos.reduce((a, v) => a + (Number(v.sizeBytes) || 0), 0);
  const labBytes = labs.reduce((a, v) => a + (Number(v.sizeBytes) || 0), 0);
  const fontBytes = fonts.reduce((a, v) => a + (Number(v && v.sizeBytes) || 0), 0);
  const totalQ = subjects.reduce((a, s) => a + ((s.topics || []).reduce((x, t) => x + (Number(t.questionCount) || 0), 0)), 0);
  // questions JSON is small; ~450 bytes/question is a useful pre-download estimate.
  const questionBytes = totalQ * 450;
  return {
    videos: videoBytes, labs: labBytes + fontBytes, fonts: fontBytes,
    questions: questionBytes, questionCount: totalQ,
    all: videoBytes + labBytes + fontBytes + questionBytes,
    videoCount: videos.length, labCount: labs.length,
  };
}

// ---------- downloaders ----------
export async function downloadQuestionsPack(subjectId, onProgress) {
  await ensureDirs();
  const data = await offlineApi.questions(subjectId);
  const questions = (data && data.questions) || data || [];
  const uri = localQuestionsPath(subjectId);
  await FileSystem.writeAsStringAsync(uri, JSON.stringify(questions));
  const info = await fileInfo(uri);
  const meta = await recordPack(`questions:${subjectId}`, {
    kind: 'questions', subjectId, count: questions.length, sizeBytes: info ? info.size : 0,
    version: data && data.version ? data.version : null,
  });
  onProgress && onProgress({ percent: 100, downloadedBytes: meta.sizeBytes, totalBytes: meta.sizeBytes });
  return meta;
}

export async function downloadVideosPack(onProgress, onlyTopicIds) {
  await ensureDirs();
  await getBaseUrl();
  const catalog = await fetchOfflineCatalog(false);
  let videos = (catalog && catalog.videos) || [];
  if (onlyTopicIds && onlyTopicIds.length) videos = videos.filter((v) => onlyTopicIds.includes(v.topicId));
  const totalBytes = videos.reduce((a, v) => a + (Number(v.sizeBytes) || 0) * 2, 0) || 1; // mp4 + live approx
  let doneBytes = 0; let doneFiles = 0; const totalFiles = videos.length * 3;
  const step = (file, frac, size) => {
    const fileBytes = size || 0;
    const pct = Math.min(100, Math.round(((doneBytes + fileBytes * frac) / totalBytes) * 100));
    onProgress && onProgress({ percent: pct, file, doneFiles, totalFiles, downloadedBytes: Math.round(doneBytes + fileBytes * frac), totalBytes });
  };
  for (const v of videos) {
    const tid = v.topicId;
    const dest = `${DIRS.videos}${encodeURIComponent(tid)}.mp4`;
    const url = v.file ? assetUrl(v.file) : videoUrl(tid, false);
    await downloadFile(url, dest, (f) => step(`${tid}.mp4`, f, Number(v.sizeBytes) || 0));
    doneBytes += Number(v.sizeBytes) || 0; doneFiles += 1;
    // live explanation (same naming contract: <topic>-live.mp4) — best effort
    try {
      const liveDest = `${DIRS.videos}${encodeURIComponent(tid)}-live.mp4`;
      await downloadFile(videoUrl(tid, true), liveDest, (f) => step(`${tid}-live.mp4`, f, Number(v.sizeBytes) || 0));
      doneFiles += 1;
    } catch (_) { doneFiles += 1; }
    doneBytes += Number(v.sizeBytes) || 0;
    // poster
    try {
      const posterDest = `${DIRS.videos}${encodeURIComponent(tid)}.jpg`;
      await downloadFile(v.poster ? assetUrl(v.poster) : posterUrl(tid), posterDest, () => {});
      doneFiles += 1;
    } catch (_) { doneFiles += 1; }
  }
  const sizeBytes = await dirSize(DIRS.videos);
  return recordPack('videos', { kind: 'videos', count: videos.length, sizeBytes, version: catalog && catalog.version });
}

export async function downloadLabsPack(onProgress) {
  await ensureDirs();
  await getBaseUrl();
  const catalog = await fetchOfflineCatalog(false);
  const labs = (catalog && catalog.labs) || [];
  const fonts = (catalog && catalog.fonts) || [];
  const sizes = packSizes(catalog || {});
  const totalBytes = sizes.labs || 1;
  let doneBytes = 0;
  for (const f of fonts) {
    const file = typeof f === 'string' ? f : (f.file || f.path || f.url || '');
    if (!file) continue;
    const url = /^https?:\/\//i.test(file) ? file : assetUrl(file.startsWith('assets/') ? file : `assets/fonts/${baseName(file)}`);
    await downloadFile(url, fontDest(file), (frac) => onProgress && onProgress({ percent: Math.min(50, Math.round(frac * 10)), file: baseName(file) }));
  }
  for (const lab of labs) {
    const slug = lab.slug || baseName(lab.file || '').replace(/\.html$/i, '');
    const file = lab.file || `assets/labs/${slug}.html`;
    await downloadFile(assetUrl(file), labDest(slug), (frac) => {
      const pct = 50 + Math.round(frac * (50 / Math.max(1, labs.length))) ;
      onProgress && onProgress({ percent: Math.min(100, pct), file: `${slug}.html` });
    });
    doneBytes += Number(lab.sizeBytes) || 0;
  }
  const sizeBytes = (await dirSize(DIRS.labs)) + (await dirSize(DIRS.fonts));
  return recordPack('labs', { kind: 'labs', count: labs.length, sizeBytes, version: catalog && catalog.version });
}

export async function downloadAllBundle(onProgress) {
  const catalog = await fetchOfflineCatalog(false);
  const subjects = (catalog && catalog.subjects) || [];
  let stage = 0;
  const wrap = (label) => (p) => onProgress && onProgress({ stage: label, percent: p && p.percent != null ? p.percent : 0, ...p });
  for (const s of subjects) { stage += 1; await downloadQuestionsPack(s.subjectId || s.id, wrap(`Questions: ${s.name || s.subjectId || s.id}`)); }
  await downloadVideosPack(wrap('Videos'), null);
  await downloadLabsPack(wrap('Labs & fonts'));
  const meta = await recordPack('all', { kind: 'all', version: catalog && catalog.version, sizeBytes: 0 });
  const packs = await getPacksMeta();
  const total = Object.entries(packs).filter(([k]) => k !== 'all').reduce((a, [, v]) => a + (v.sizeBytes || 0), 0);
  packs.all = { ...meta, sizeBytes: total };
  await savePacksMeta(packs);
  return packs.all;
}

export async function checkForPackUpdate() {
  const cached = await getOfflineCatalogCached();
  let fresh = null;
  try { fresh = await offlineApi.catalog(); } catch (_) { return { updateAvailable: false, currentVersion: cached && cached.version, latestVersion: cached && cached.version, offline: true }; }
  if (fresh) await saveOfflineCatalogCached(fresh);
  const cur = cached && cached.version;
  const latest = fresh && fresh.version;
  return { updateAvailable: !!latest && cur !== latest, currentVersion: cur || null, latestVersion: latest || null };
}

export async function deletePack(kind, subjectId) {
  await ensureDirs();
  if (kind === 'questions' && subjectId) {
    await deleteIfExists(localQuestionsPath(subjectId));
    await removePackMeta(`questions:${subjectId}`);
  } else if (kind === 'videos') {
    await deleteIfExists(DIRS.videos); await ensureDirs(); await removePackMeta('videos');
  } else if (kind === 'labs') {
    await deleteIfExists(DIRS.labs); await deleteIfExists(DIRS.fonts); await ensureDirs(); await removePackMeta('labs');
  } else if (kind === 'all') {
    await deleteIfExists(OFFLINE_ROOT); await ensureDirs();
    await savePacksMeta({});
    return {};
  }
  return getPacksMeta();
}

export async function listPacks() {
  const meta = await getPacksMeta();
  const out = [];
  for (const [key, v] of Object.entries(meta)) {
    let realSize = v.sizeBytes || 0;
    if (v.kind === 'videos') realSize = await dirSize(DIRS.videos);
    if (v.kind === 'labs') realSize = (await dirSize(DIRS.labs)) + (await dirSize(DIRS.fonts));
    if (v.kind === 'questions' && v.subjectId) { const i = await fileInfo(localQuestionsPath(v.subjectId)); if (i) realSize = i.size; }
    out.push({ key, ...v, sizeBytes: realSize });
  }
  return out;
}

// ---------- local-first question selection ----------
function seededShuffleWithSeed(arr, seedText) {
  const out = [...arr];
  const rnd = mulberry32(hashSeed(seedText));
  for (let i = out.length - 1; i > 0; i -= 1) { const j = Math.floor(rnd() * (i + 1)); const t = out[i]; out[i] = out[j]; out[j] = t; }
  return out;
}
/** Unseen-first (answered ids from local progress), seeded-shuffled within each group. */
export async function localQueue(subjectId, topicId, count) {
  const fromPack = subjectId ? await loadLocalQuestionsFile(subjectId) : null;
  let pool = fromPack || [];
  if (!pool.length) {
    // fall back to cached catalog questions
    try {
      const t = await AsyncStorage.getItem(CATALOG_KEY);
      const cat = t ? safeParse(t, null) : null;
      const subj = cat && cat.subjects && subjectId ? cat.subjects[subjectId] : null;
      if (subj) pool = (subj.topics || []).flatMap((tp) => (tp.questions || []).map((q) => ({ ...q, topicId: tp.id })));
    } catch (_) {}
  }
  if (topicId) pool = pool.filter((q) => !q.topicId || q.topicId === topicId);
  const progress = await getProgress();
  const answered = (progress && progress.answeredQuestions) || {};
  const unseen = pool.filter((q) => !answered[q.id]);
  const seen = pool.filter((q) => answered[q.id]);
  const seed = `${subjectId || ''}:${topicId || ''}:${new Date().toISOString().slice(0, 10)}`;
  const merged = [...seededShuffleWithSeed(unseen, seed + ':u'), ...seededShuffleWithSeed(seen, seed + ':s')];
  return count ? merged.slice(0, count) : merged;
}

export async function getCachedCatalogLocal() {
  try { const t = await AsyncStorage.getItem(CATALOG_KEY); return t ? safeParse(t, null) : null; } catch (_) { return null; }
}
