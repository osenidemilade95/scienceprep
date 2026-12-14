// GitHub-releases auto-update (ExamPrep pattern, SciencePrep repo).
// On launch when online: compare latest tag_name (strip v) vs app version;
// if newer, alert -> Linking.openURL(browser_download_url of the APK asset).
import { Alert, Linking, Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Application from 'expo-application';
import * as FileSystem from 'expo-file-system';
import * as IntentLauncher from 'expo-intent-launcher';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { peekBaseUrl } from './api';

let reloadApp = () => false;
try {
  const ds = require('react-native/Libraries/Core/Devtools/DevSettings');
  if (ds && ds.reload) reloadApp = () => { ds.reload(); return true; };
} catch (_) {}

export const RELEASES_API = 'https://api.github.com/repos/osenidemilade95/scienceprep-app/releases/latest';
const CHECK_THROTTLE_MS = 6 * 60 * 60 * 1000;
let lastCheckAt = 0;

export function currentVersion() {
  return (Constants.expoConfig && Constants.expoConfig.version) || Application.nativeApplicationVersion || '1.0.0';
}
export const parseVersion = (v) => String(v || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
export const isNewer = (a, b) => {
  const pa = parseVersion(a); const pb = parseVersion(b);
  for (let i = 0; i < 4; i += 1) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  }
  return false;
};

// Returns { latestVersion, notes, apkUrl, assetName, tag } or null. Fails silently offline.
export async function checkForUpdate({ force = false } = {}) {
  const now = Date.now();
  if (!force && now - lastCheckAt < CHECK_THROTTLE_MS) return null;
  lastCheckAt = now;
  try {
    const base = peekBaseUrl().replace(/\/+$/, '');
    const sres = await fetch(`${base}/api/app/version`, {
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined,
    });
    if (sres.ok) {
      const sv = await sres.json();
      const latest = String(sv.version || '').replace(/^v/i, '');
      if (latest && isNewer(latest, currentVersion())) {
        return {
          latestVersion: latest, tag: latest,
          notes: String(sv.notes || '').slice(0, 600),
          apkUrl: sv.apkUrl ? (sv.apkUrl.startsWith('http') ? sv.apkUrl : base + sv.apkUrl) : null,
          assetName: 'SciencePrep-latest.apk', source: 'server', apkSize: sv.apkSize || null,
        };
      }
      const b = sv.bundle;
      if (b && b.version && b.url && String(b.nativeVersion || '') === currentVersion()) {
        const applied = await appliedBundleVersion();
        if (String(b.version) !== applied) {
          return {
            kind: 'ota', latestVersion: String(b.version), tag: String(b.version),
            notes: String(sv.notes || '').slice(0, 600),
            bundleUrl: b.url.startsWith('http') ? b.url : base + b.url,
            sha256: String(b.sha256 || '').toLowerCase(), bundleSize: b.size || null, source: 'server',
          };
        }
      }
    }
  } catch (_) {}
  try {
    const res = await fetch(RELEASES_API, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined,
    });
    if (!res.ok) return null;
    const rel = await res.json();
    const latest = String(rel.tag_name || '').replace(/^v/i, '');
    if (!latest || !isNewer(latest, currentVersion())) return null;
    const assets = rel.assets || [];
    const asset = assets.find((a) => /scienceprep-latest\.apk$/i.test(a.name || '')) || assets.find((a) => /\.apk$/i.test(a.name || ''));
    return {
      latestVersion: latest, tag: rel.tag_name,
      notes: String(rel.body || '').slice(0, 600),
      apkUrl: asset && asset.browser_download_url ? asset.browser_download_url : rel.html_url,
      assetName: asset ? asset.name : 'SciencePrep-latest.apk',
    };
  } catch (_) { return null; }
}

export function promptForUpdate(info) {
  if (!info) return;
  if (info.kind === 'ota') {
    const mb = info.bundleSize ? ` (about ${Math.max(1, Math.round(info.bundleSize / 1048576))} MB)` : '';
    Alert.alert(
      'Quick SciencePrep update ready',
      `A code-only update${mb} is ready — it downloads inside the app and applies without reinstalling.\n\n${info.notes || ''}`,
      [
        { text: 'Later', style: 'cancel' },
        { text: 'Download now', onPress: () => { downloadAndApplyOta(info).catch((e) => Alert.alert('Update failed', e.message || 'Please try again.')); } },
      ],
    );
    return;
  }
  Alert.alert(
    `SciencePrep v${info.latestVersion} is ready`,
    `${info.notes || `You are on v${currentVersion()}.`}\n\nDownloads inside the app with a progress bar, then opens the installer.`,
    [
      { text: 'Later', style: 'cancel' },
      { text: 'Download in app', onPress: () => { downloadAndInstallApk(info).catch((e) => Alert.alert('Update failed', e.message || 'Please try again.')); } },
    ],
  );
}

export async function checkAndPromptOnLaunch() {
  try {
    const info = await checkForUpdate({ force: true });
    if (info) promptForUpdate(info);
    return info;
  } catch (_) { return null; }
}
export async function checkNowInteractive() {
  const info = await checkForUpdate({ force: true });
  if (info) { promptForUpdate(info); return info; }
  Alert.alert('SciencePrep', `You are up to date (v${currentVersion()}).`);
  return null;
}

// ---------- In-app downloads (progress) + code-only OTA bundle ----------
const OTA_DIR = () => `${FileSystem.cacheDirectory}ota/`;
const OTA_BUNDLE = () => `${OTA_DIR()}index.android.bundle`;
const OTA_HEALTHY = () => `${OTA_DIR()}healthy`;
const progressListeners = new Set();
export function subscribeUpdateProgress(fn) { progressListeners.add(fn); return () => progressListeners.delete(fn); }
function emitProgress(p) { progressListeners.forEach((fn) => { try { fn(p); } catch (_) {} }); }

export function embeddedBundleVersion() {
  const extra = (Constants.expoConfig && Constants.expoConfig.extra) || {};
  return String(extra.bundleVersion || currentVersion());
}
export async function appliedBundleVersion() {
  try { return (await AsyncStorage.getItem('scienceprep_ota_bundle_v1')) || embeddedBundleVersion(); }
  catch (_) { return embeddedBundleVersion(); }
}
async function ensureOtaDir() {
  const dir = OTA_DIR();
  const info = await FileSystem.getInfoAsync(dir);
  if (!info.exists) await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
}
export async function markOtaHealthy() {
  try {
    const applied = await appliedBundleVersion();
    if (applied !== embeddedBundleVersion()) {
      await ensureOtaDir();
      await FileSystem.writeAsStringAsync(OTA_HEALTHY(), '1');
    }
  } catch (_) {}
}
function resumable(url, dest, onProgress, expectedSize) {
  return FileSystem.createDownloadResumable(url, dest, { cache: false }, (s) => {
    let pct = 0;
    if (s.totalBytesExpectedToWrite > 0) pct = Math.round((s.totalBytesWritten / s.totalBytesExpectedToWrite) * 100);
    else if (expectedSize > 0) pct = Math.min(100, Math.round((s.totalBytesWritten / expectedSize) * 100));
    if (onProgress) onProgress(pct);
  });
}
async function downloadWithStallWatch(url, dest, expectedSize, onPct) {
  let lastAt = Date.now();
  const dl = resumable(url, dest, (pct) => { lastAt = Date.now(); if (onPct) onPct(pct); }, expectedSize);
  const watcher = setInterval(() => {
    if (Date.now() - lastAt > 25000) { try { dl.cancelAsync().catch(() => {}); } catch (_) {} }
  }, 5000);
  try {
    return await dl.downloadAsync();
  } finally {
    clearInterval(watcher);
  }
}
async function openApkInstaller(dest) {
  const uri = await FileSystem.getContentUriAsync(dest);
  const launch = (async () => {
    try {
      await IntentLauncher.startActivityAsync('android.intent.action.VIEW', { data: uri, flags: 268435457, type: 'application/vnd.android.package-archive' });
    } catch (_) {
      await Linking.openURL(uri);
    }
  })();
  launch.catch(() => {});
  // Never hang the UI if the installer intent does not settle.
  await Promise.race([
    launch,
    new Promise((_, reject) => setTimeout(() => reject(new Error('installer-timeout')), 15000)),
  ]);
}
async function downloadAndInstallApkInner(info, onProgress) {
  const dest = `${FileSystem.cacheDirectory}SciencePrep-update.apk`;
  // Reuse an already-downloaded update file instead of fetching it again.
  let reuse = false;
  try {
    const meta = JSON.parse((await AsyncStorage.getItem('scienceprep_apk_update_v1')) || 'null');
    const existing = await FileSystem.getInfoAsync(dest);
    if (existing.exists && existing.size > 0 && meta && meta.version === info.latestVersion && (!info.apkSize || existing.size === info.apkSize)) reuse = true;
  } catch (_) {}
  if (!reuse) {
    emitProgress({ kind: 'apk', label: 'Downloading app update', pct: 0 });
    const res = await downloadWithStallWatch(info.apkUrl, dest, info.apkSize, (pct) => { emitProgress({ kind: 'apk', label: 'Downloading app update', pct }); if (onProgress) onProgress(pct); });
    if (!res || res.status !== 200) throw new Error('Download failed — please retry.');
    try {
      const finfo = await FileSystem.getInfoAsync(dest);
      await AsyncStorage.setItem('scienceprep_apk_update_v1', JSON.stringify({ version: info.latestVersion, size: finfo.exists ? finfo.size : null }));
    } catch (_) {}
    if (onProgress) onProgress(100);
  } else {
    emitProgress({ kind: 'apk', label: 'Update already downloaded — opening installer', pct: 100 });
    if (onProgress) onProgress(100);
  }
  emitProgress({ kind: 'apk', label: 'Opening installer…', pct: 100 });
  if (Platform.OS === 'android') {
    try {
      await openApkInstaller(dest);
    } catch (_) {
      emitProgress({ kind: 'apk', label: 'Download complete — tap Download & install to retry the installer', pct: 100, done: true });
      Alert.alert('Download complete', 'The update downloaded, but Android did not open the installer. If asked, allow "Install unknown apps" for SciencePrep in Android Settings, then tap Download & install again.');
      return;
    }
  }
  emitProgress({ kind: 'apk', label: 'Installer opened — tap Install to finish', pct: 100, done: true });
}
// Binary-safe SHA-256 (the release bundle is Hermes bytecode, not text).
function sha256Hex(bytes) {
  const K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
  let H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  const len = bytes.length;
  const bitLen = len * 8;
  const withPad = (((len + 9 + 63) >> 6) << 6);
  const msg = new Uint8Array(withPad);
  msg.set(bytes);
  msg[len] = 0x80;
  const dv = new DataView(msg.buffer);
  dv.setUint32(withPad - 4, bitLen >>> 0);
  dv.setUint32(withPad - 8, Math.floor(bitLen / 4294967296));
  const w = new Uint32Array(64);
  for (let off = 0; off < withPad; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H = [(H[0] + a) >>> 0, (H[1] + b) >>> 0, (H[2] + c) >>> 0, (H[3] + d) >>> 0, (H[4] + e) >>> 0, (H[5] + f) >>> 0, (H[6] + g) >>> 0, (H[7] + h) >>> 0];
  }
  return H.map((x) => x.toString(16).padStart(8, '0')).join('');
}
async function sha256OfFile(path) {
  const b64 = await FileSystem.readAsStringAsync(path, { encoding: FileSystem.EncodingType.Base64 });
  const alph = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const table = {};
  for (let i = 0; i < 64; i += 1) table[alph[i]] = i;
  const clean = b64.replace(/[^A-Za-z0-9+/=]/g, '');
  const bytes = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let oi = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = table[clean[i]]; const b = table[clean[i + 1]];
    const c = clean[i + 2] === '=' ? 0 : table[clean[i + 2]];
    const d = clean[i + 3] === '=' ? 0 : table[clean[i + 3]];
    bytes[oi] = (a << 2) | (b >> 4); oi += 1;
    if (clean[i + 2] !== '=') { bytes[oi] = ((b & 15) << 4) | (c >> 2); oi += 1; }
    if (clean[i + 3] !== '=') { bytes[oi] = ((c & 3) << 6) | d; oi += 1; }
  }
  return sha256Hex(bytes.subarray(0, oi));
}
async function downloadAndApplyOtaInner(info, onProgress) {
  await ensureOtaDir();
  const tmp = `${OTA_DIR()}index.android.bundle.tmp`;
  emitProgress({ kind: 'ota', label: 'Downloading quick update', pct: 0 });
  const res = await downloadWithStallWatch(info.bundleUrl, tmp, info.bundleSize, (pct) => { emitProgress({ kind: 'ota', label: 'Downloading quick update', pct }); if (onProgress) onProgress(pct); });
  if (!res || res.status !== 200) throw new Error('Download failed — please retry.');
  const finfo = await FileSystem.getInfoAsync(tmp);
  if (!finfo.exists || !finfo.size) throw new Error('Downloaded update was empty.');
  if (info.bundleSize && finfo.size !== info.bundleSize) throw new Error('Downloaded update is incomplete — please retry.');
  if (info.sha256) {
    emitProgress({ kind: 'ota', label: 'Verifying update…', pct: 100 });
    const digest = await sha256OfFile(tmp);
    if (digest !== info.sha256) throw new Error('Update failed its safety check — not applied.');
  }
  await FileSystem.deleteAsync(OTA_BUNDLE(), { idempotent: true });
  await FileSystem.moveAsync({ from: tmp, to: OTA_BUNDLE() });
  await AsyncStorage.setItem('scienceprep_ota_bundle_v1', String(info.latestVersion));
  emitProgress({ kind: 'ota', label: 'Update ready — restarting…', pct: 100, done: true });
  setTimeout(() => {
    let ok = false;
    try { ok = reloadApp(); } catch (_) {}
    if (!ok) Alert.alert('Update ready', 'Code update downloaded. Close and reopen SciencePrep to finish applying it.');
  }, 350);
}

// Wrappers: a failed update always clears the progress banner (with a
// retry message) instead of leaving it stuck at the last percentage.
export async function downloadAndInstallApk(info, onProgress) {
  try {
    return await downloadAndInstallApkInner(info, onProgress);
  } catch (e) {
    emitProgress({ kind: 'apk', label: 'Download failed — tap to retry', pct: 0, done: true });
    throw e;
  }
}
export async function downloadAndApplyOta(info, onProgress) {
  try {
    return await downloadAndApplyOtaInner(info, onProgress);
  } catch (e) {
    emitProgress({ kind: 'ota', label: 'Update failed — tap to retry', pct: 0, done: true });
    throw e;
  }
}
