// Pure helpers (no RN imports) so they can be unit-checked in plain node too.
export function hashSeed(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a += 0x6D2B79F5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function seededShuffle(arr, seedText) {
  const out = [...(arr || [])];
  const rnd = mulberry32(hashSeed(seedText == null ? 'scienceprep' : String(seedText)));
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rnd() * (i + 1));
    const tmp = out[i]; out[i] = out[j]; out[j] = tmp;
  }
  return out;
}
export function formatBytes(n) {
  const v = Number(n) || 0;
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`;
  if (v < 1024 * 1024 * 1024) return `${(v / (1024 * 1024)).toFixed(1)} MB`;
  return `${(v / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
export function todayKey(d) {
  const x = d ? new Date(d) : new Date();
  const y = x.getFullYear(); const m = String(x.getMonth() + 1).padStart(2, '0'); const day = String(x.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
export function computeStreak(activityDates) {
  const set = new Set((activityDates || []).map((d) => String(d).slice(0, 10)));
  if (!set.size) return 0;
  let streak = 0;
  const cur = new Date();
  // Start today if active today, else yesterday (a streak survives until end of today).
  if (!set.has(todayKey(cur))) cur.setDate(cur.getDate() - 1);
  while (set.has(todayKey(cur))) { streak += 1; cur.setDate(cur.getDate() - 1); }
  return streak;
}
export function daysUntilJuly1(examYear) {
  const y = Number(examYear);
  if (!y || !Number.isFinite(y)) return null;
  const target = new Date(y, 6, 1, 0, 0, 0);
  const now = new Date();
  if (target.getTime() <= now.getTime()) return 0;
  return Math.ceil((target.getTime() - now.getTime()) / 86400000);
}
export function slugify(s) {
  return String(s || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
export function initials(name) {
  const p = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!p.length) return 'SP';
  return (p[0][0] + (p[1] ? p[1][0] : '')).toUpperCase();
}
export function safeParse(text, fallback) {
  try { return JSON.parse(text); } catch (_) { return fallback; }
}
export function getQuestionText(q) {
  if (!q) return '';
  return q.q || q.question || q.text || q.prompt || '';
}
export function getOptions(q) {
  const raw = q?.options || q?.choices || [];
  if (!Array.isArray(raw)) return [];
  return raw.map((o) => {
    if (o == null) return '';
    if (typeof o === 'string') return o;
    return o.text || o.label || o.value || String(o);
  });
}
/** Answer may be index (number), letter "A"-"D", option text, or correctIndex. */
export function getAnswerIndex(q) {
  if (!q) return -1;
  const opts = getOptions(q);
  if (typeof q.correctIndex === 'number') return q.correctIndex;
  if (typeof q.answerIndex === 'number') return q.answerIndex;
  const a = q.answer != null ? q.answer : (q.correct != null ? q.correct : q.correctAnswer);
  if (typeof a === 'number') return a;
  if (typeof a === 'string' && a.trim()) {
    const t = a.trim();
    if (/^[A-Da-d]$/.test(t)) return t.toUpperCase().charCodeAt(0) - 65;
    const idx = opts.findIndex((o) => String(o).trim() === t.trim());
    if (idx >= 0) return idx;
    const num = Number(t);
    if (Number.isInteger(num) && String(num).length) return num;
  }
  return -1;
}
export function isCorrectAnswer(q, pickedIndex) {
  const idx = getAnswerIndex(q);
  return idx >= 0 && idx === pickedIndex;
}
export function profileOf(user) {
  if (!user) return {};
  return { ...(user.profile || {}), ...user };
}
export function stripMarkdownLite(text) {
  return String(text || '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .trim();
}
