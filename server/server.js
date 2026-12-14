'use strict';
/* SciencePrep backend: auth, profiles, progress sync, catalog, admin question API.
   Zero dependencies (Node built-ins only). Also serves the frontend statically.
   Config via env or server/.env.local: PORT, AUTH_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD, DATA_FILE */
const http = require('http');
const fs = require('fs');
const { spawn, execFile } = require('child_process');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data', 'store.json');
const SEED_FILE = path.join(__dirname, 'catalog.seed.json');
const PORT = parseInt(process.env.PORT || '4180', 10);
const HOST = process.env.HOST || '127.0.0.1';

// --- tiny .env.local loader (no deps) ---
(function loadEnv() {
  try {
    const txt = fs.readFileSync(path.join(__dirname, '.env.local'), 'utf8');
    txt.split(/\r?\n/).forEach(line => {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    });
  } catch (e) { /* optional */ }
})();

const AUTH_SECRET = process.env.AUTH_SECRET || 'dev-only-change-me';
if (AUTH_SECRET === 'dev-only-change-me') {
  console.warn('[scienceprep] WARNING: AUTH_SECRET not set, using dev default. Set a real secret in server/.env.local before real use.');
}

// --- Groq (AI question refine; staff-only, key never leaves the server) ---
// Key sources, in order: GROQ_API_KEY env / .env.local, then the Zandex
// workspace env file (GROQ_KEY_FILE override, default ../zandex_work/.env).
function groqApiKey() {
  if (process.env.GROQ_API_KEY && process.env.GROQ_API_KEY.trim()) return process.env.GROQ_API_KEY.trim();
  const candidates = [
    process.env.GROQ_KEY_FILE,
    '/data/workspace/zandex_work/.env',
    path.resolve(ROOT, '..', 'zandex_work', '.env')
  ].filter(Boolean);
  for (const file of candidates) {
    try {
      const m = fs.readFileSync(file, 'utf8').match(/^\s*GROQ_API_KEY\s*=\s*(.+?)\s*$/m);
      if (m) {
        const v = m[1].replace(/^["']|["']$/g, '').trim();
        if (v) return v;
      }
    } catch (e) { /* try next candidate */ }
  }
  return '';
}
const GROQ_MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
// Model-switching format: override per feature in server/.env.local, then
// restart the scienceprep service — no code edits needed. Examples:
//   AI_TUTOR_MODEL=openai/gpt-oss-120b
//   AI_REFINE_MODEL=openai/gpt-oss-20b
//   AI_ADVICE_MODEL=openai/gpt-oss-120b
//   AI_GENERATE_MODEL=openai/gpt-oss-120b
const AI_MODELS = {
  tutor: process.env.AI_TUTOR_MODEL || GROQ_MODEL,
  advice: process.env.AI_ADVICE_MODEL || GROQ_MODEL,
  refine: process.env.AI_REFINE_MODEL || GROQ_MODEL,
  generate: process.env.AI_GENERATE_MODEL || GROQ_MODEL,
};
// Models a student may pick for their own AI tutor chat (in-app switching).
const TUTOR_MODELS = [
  { id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B', provider: 'groq', setting: 'default' },
  { id: 'openai/gpt-oss-20b', label: 'GPT-OSS 20B', provider: 'groq', setting: 'default' },
  { id: 'qwen/qwen3.8-27b', label: 'Qwen 3.8 27B', provider: 'groq', setting: 'default' },
  { id: 'allam-2-7b', label: 'Allam 2 7B', provider: 'groq', setting: 'default' },
  { id: 'opencode/muse-ember-1.1-free', label: 'Muse Ember 1.1 Free · max', provider: 'opencode', setting: 'max' },
  { id: 'opencode/big-pickle', label: 'Big Pickle', provider: 'opencode', setting: 'default' },
  { id: 'opencode/deepseek-v4.1-flash-free', label: 'DeepSeek V4.1 Flash Free · max', provider: 'opencode', setting: 'max' },
  { id: 'opencode/flint-v1.1-free', label: 'Flint V1.1 Free', provider: 'opencode', setting: 'default' },
  { id: 'opencode/hy4-flash-free', label: 'Hy4 Flash Free · high', provider: 'opencode', setting: 'high' },
  { id: 'opencode/iceman-free', label: 'Iceman Free', provider: 'opencode', setting: 'default' },
  { id: 'opencode/mimo-v2.6-flash-free', label: 'Mimo V2.6 Flash Free', provider: 'opencode', setting: 'default' },
  { id: 'opencode/nemotron-3.5-lightning-free', label: 'Nemotron 3.5 Lightning Free', provider: 'opencode', setting: 'default' },
  { id: 'opencode/nemotron-3.5-super-vl-free', label: 'Nemotron 3.5 Super VL Free · xhigh', provider: 'opencode', setting: 'xhigh' },
  { id: 'opencode/subq-savant-1.4-free', label: 'SubQ Savant 1.4 Free · max', provider: 'opencode', setting: 'max' },
  { id: 'opencode/tidepool-alpha-free', label: 'Tidepool Alpha Free · max', provider: 'opencode', setting: 'max' },
];
const AI_MODEL_ALLOWLIST = TUTOR_MODELS.map((m) => m.id);
const AI_MODEL_LABELS = Object.fromEntries(TUTOR_MODELS.map((m) => [m.id, m.label]));
function cleanAiModel(m) { const s = String(m || ''); return AI_MODEL_ALLOWLIST.includes(s) ? s : null; }
function ocModelArg(id) { const m = TUTOR_MODELS.find((x) => x.id === id); return m && m.provider === 'opencode' ? (m.setting && m.setting !== 'default' ? id + '#' + m.setting : id) : id; }
const aiHits = new Map();
function aiRateLimited(userId) {
  const now = Date.now();
  const hits = (aiHits.get(userId) || []).filter(t => now - t < 60000);
  hits.push(now);
  aiHits.set(userId, hits);
  return hits.length > 10;
}
function cleanStrList(v, maxItems, maxLen) {
  if (!Array.isArray(v)) return [];
  return v.filter(x => typeof x === 'string' && x.trim()).slice(0, maxItems).map(x => x.trim().slice(0, maxLen));
}
function parseLooseJson(text) {
  const clean = String(text || '').replace(/```(?:json)?/gi, '');
  const start = clean.indexOf('{');
  const end = clean.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('AI reply was not JSON');
  return JSON.parse(clean.slice(start, end + 1));
}
async function groqRefineQuestion(input) {
  const key = groqApiKey();
  if (!key) {
    const e = new Error('AI refine is not configured on the server yet.');
    e.status = 503;
    throw e;
  }
  const system = [
    'You are a question-quality editor for SciencePrep, an O-Level / UTME (JAMB) / WAEC exam-prep app for Nigerian students.',
    'Your job is to refine ONE multiple-choice question a teacher just typed and return practical suggestions. You never save anything; the teacher decides.',
    '',
    'Context: subject and topic are given. Audience is Senior Secondary students preparing for WAEC, JAMB/UTME or JUPEB-equivalent syllabuses.',
    '',
    'Workflow:',
    '1. Check the stem and options: clear unambiguous stem; exactly one defensibly correct option; plausible distractors that are clearly wrong; no duplicate or overlapping options; no accidental giveaway by option length/form; consistent grammar and units.',
    '2. Solve the question yourself and verify the keyed answer. If the key looks wrong, say so in issues and set suggestedAnswer to the correct option index.',
    '3. Keep the teacher\'s intent, subject and topic. Do not raise difficulty beyond O-Level/UTME level, and do not change what is being tested unless the stem is broken.',
    '4. Write a short explanation students can learn from: why the correct answer is right and, where useful, why a tempting wrong option fails.',
    '5. Score the ORIGINAL as typed from 0-100 (100 = publish as-is).',
    '',
    'Output: return ONLY a JSON object (no markdown fences, no commentary) with keys:',
    'refinedQuestion (string), refinedOptions (array of exactly 4 strings, same order as input unless an option is duplicate/garbled — fix it in place),',
    'suggestedAnswer (integer 0-3, or null if you cannot verify), refinedExplanation (string),',
    'issues (array of short strings; empty if none), improvements (array of short strings describing changes made),',
    'qualityScore (integer 0-100), summary (one sentence).',
    '',
    'Guardrails: do not invent facts; if unsure, say so in issues instead of guessing. Preserve the correct-answer position unless the key itself must change.'
  ].join('\n');
  const userPayload = {
    subjectId: input.subjectId || '', topicId: input.topicId || '', difficulty: input.difficulty || '',
    question: input.q, options: input.options.map((o, i) => 'ABCD'[i] + '. ' + o),
    keyedAnswer: input.answer != null ? 'ABCD'[input.answer] : null,
    explanation: input.explanation || ''
  };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  let res;
  try {
    res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
      signal: ctrl.signal,
      body: JSON.stringify({
        model: AI_MODELS.refine, temperature: 0.2, max_tokens: 1200,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: JSON.stringify(userPayload) }
        ]
      })
    });
  } catch (err) {
    const e = new Error('AI refine request failed (network or timeout). Please try again.');
    e.status = 502;
    throw e;
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    let detail = '';
    try { detail = String((await res.text()) || '').slice(0, 200); } catch (e2) {}
    const e = new Error('AI provider returned HTTP ' + res.status + (detail ? ': ' + detail : ''));
    e.status = 502;
    throw e;
  }
  const data = await res.json().catch(() => null);
  const text = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  if (!text) {
    const e = new Error('AI provider returned an empty reply.');
    e.status = 502;
    throw e;
  }
  let parsed;
  try {
    parsed = parseLooseJson(text);
  } catch (err) {
    const e = new Error('AI reply could not be read. Please try again.');
    e.status = 502;
    throw e;
  }
  const refinedOptions = cleanStrList(parsed.refinedOptions, 4, 300)
    .map(o => o.replace(/^[A-Da-d][.)]\s+/, '').trim()).filter(Boolean);
  let score = Number(parsed.qualityScore);
  if (!Number.isFinite(score)) score = null;
  else score = Math.max(0, Math.min(100, Math.round(score)));
  return {
    refinedQuestion: typeof parsed.refinedQuestion === 'string' && parsed.refinedQuestion.trim() ? parsed.refinedQuestion.trim().slice(0, 600) : input.q,
    refinedOptions: refinedOptions.length === 4 ? refinedOptions : input.options.slice(),
    suggestedAnswer: Number.isInteger(parsed.suggestedAnswer) && parsed.suggestedAnswer >= 0 && parsed.suggestedAnswer < 4 ? parsed.suggestedAnswer : null,
    refinedExplanation: typeof parsed.refinedExplanation === 'string' ? parsed.refinedExplanation.trim().slice(0, 2000) : '',
    issues: cleanStrList(parsed.issues, 8, 240),
    improvements: cleanStrList(parsed.improvements, 8, 240),
    qualityScore: score,
    summary: typeof parsed.summary === 'string' ? parsed.summary.trim().slice(0, 300) : '',
    model: (data && data.model) || AI_MODELS.refine
  };
}

// --- Lesson help chat: teachers, AI tutor, attachments ---
const GROQ_VISION_MODEL = process.env.GROQ_VISION_MODEL || 'meta-llama/llama-4-scout-17b-16e-instruct';
let videoManifestCache = null;
function videoForTopic(topicId) {
  try {
    if (!videoManifestCache) {
      const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'videos', 'manifest.json'), 'utf8'));
      videoManifestCache = {};
      (Array.isArray(raw) ? raw : []).forEach(e => { if (e && e.topicId) videoManifestCache[e.topicId] = e; });
    }
    const e = videoManifestCache[topicId];
    if (!e || !e.file) return null;
    const src = /^https?:/.test(e.file) ? e.file : '/' + String(e.file).replace(/^\//, '');
    return { src, poster: e.poster ? '/' + String(e.poster).replace(/^\//, '') : null, durationSec: e.durationSec || null };
  } catch (err) { return null; }
}
let uniDataCache = null;
function universityCourseEntry(name, courseId) {
  try {
    if (!uniDataCache) uniDataCache = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'data', 'universities.json'), 'utf8'));
    const list = Array.isArray(uniDataCache) ? uniDataCache : [];
    const university = list.find(u => u.name === name) || null;
    const entry = university ? ((university.courses || []).find(c => c.courseId === courseId) || null) : null;
    return { university, entry };
  } catch (e) { return { university: null, entry: null }; }
}
async function groqCourseAdvice(ctx) {
  const system = [
    'You are a study and admissions advisor inside SciencePrep, an O-Level / UTME (JAMB) / JUPEB exam-prep app for Nigerian students.',
    'You are given the student\'s selected course, chosen university (with entry data from our dataset), current subjects, and their actual progress so far. Advise ONLY from this context.',
    '',
    'Rules:',
    '1. If a cut-off score or JUPEB minimum points value is null in the context, say plainly that our dataset has no verified figure for it — never invent a score.',
    '2. Check subject coverage: name any UTME subjects for this course/university that are missing from the student\'s current subjects, and say why that matters.',
    '3. Base progress comments on the numbers given: strongest and weakest subjects, weakest topics (accuracy + completion), overall accuracy and pace. Use ONLY the numbers in the context exactly as given (overallPct, accuracyPct, answered, totalQuestions, per-subject figures) — never invent, recompute or re-total any figure. If a number is not in the context, say you do not have it. If they have barely started, say so kindly and focus on starting points.',
    '4. Give a realistic two-week starter plan tied to their daily target and exam year (if given): which subjects/topics first, in what order, and how to use lessons, practice, mocks and study sessions.',
    '5. End with one encouraging line and one reflect question.',
    '',
    'Style: plain text with short headed sections (Requirements check / Your progress so far / Fix first / Two-week starter plan), simple English, under 350 words. No markdown tables, no code fences.'
  ].join('\n');
  const reply = await callGroqModel(AI_MODELS.advice, [
    { role: 'system', content: system },
    { role: 'user', content: JSON.stringify(ctx) }
  ], 1600, { reasoning_effort: 'low' });
  return { advice: String(reply || '').replace(/^```[a-z]*\s*/i, '').replace(/```\s*$/, '').trim().slice(0, 4000), model: AI_MODELS.advice };
}
function findTopic(subjectId, topicId) {
  const s = subjectId && store.catalog.subjects ? store.catalog.subjects[subjectId] : null;
  if (!s) return null;
  const t = (s.topics || []).find(x => x.id === topicId);
  return t ? { subject: s, topic: t } : null;
}
function isOnlineNow(u) {
  if (!u || !u.lastActiveAt) return false;
  const t = new Date(u.lastActiveAt).getTime();
  return Number.isFinite(t) && (Date.now() - t) < 120000;
}
function canAccessThread(thread, user) {
  if (!thread || !user) return false;
  if (user.id === thread.studentId) return true;
  if (user.role === 'admin') return true;
  return thread.teacherId === user.id && (user.role === 'teacher' || user.role === 'admin');
}
function serializeThread(thread, viewer, withMessages) {
  const teacher = thread.teacherId ? store.users.find(u => u.id === thread.teacherId) : null;
  const student = store.users.find(u => u.id === thread.studentId);
  const isStudentSide = viewer && viewer.id === thread.studentId;
  const since = isStudentSide ? thread.readByStudentAt : thread.readByTeacherAt;
  const unread = (thread.messages || []).filter(m => {
    if (since && !(m.createdAt > since)) return false;
    return isStudentSide ? m.senderRole !== 'student' : m.senderRole === 'student';
  }).length;
  const found = findTopic(thread.subjectId, thread.topicId);
  const last = (thread.messages || [])[thread.messages.length - 1] || null;
  const out = {
    id: thread.id, mode: thread.mode, subjectId: thread.subjectId || '', topicId: thread.topicId || '',
    subjectName: found ? found.subject.name : (thread.subjectId || ''),
    topicName: found ? found.topic.name : '',
    teacherId: thread.teacherId || null, teacherName: teacher ? teacher.name : null,
    teacherOnline: teacher ? isOnlineNow(teacher) : false, teacherLastActiveAt: teacher ? (teacher.lastActiveAt || null) : null,
    studentId: thread.studentId, studentName: student ? student.name : (thread.studentName || ''),
    createdAt: thread.createdAt, updatedAt: thread.updatedAt, unread, messageCount: (thread.messages || []).length,
    video: thread.topicId ? videoForTopic(thread.topicId) : null,
    lastMessage: last ? { body: String(last.body || '').replace(/\*\*/g, ''), senderRole: last.senderRole, createdAt: last.createdAt, hasAttachment: !!last.attachment } : null
  };
  if (withMessages) out.messages = thread.messages || [];
  return out;
}
async function callGroqModel(model, messages, maxTokens, extraBody) {
  const key = groqApiKey();
  if (!key) {
    const e = new Error('AI tutor is not configured on the server yet.');
    e.status = 503;
    throw e;
  }
  let res = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 35000);
    try {
      res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
        signal: ctrl.signal,
        body: JSON.stringify({ model, messages, max_tokens: maxTokens || 900, temperature: 0.3, ...(extraBody || {}) })
      });
    } catch (err) {
      clearTimeout(timer);
      const e = new Error('AI tutor request failed (network or timeout). Please try again.');
      e.status = 502;
      throw e;
    }
    clearTimeout(timer);
    if (res.ok || res.status !== 429 || attempt === 1) break;
    let waitS = 12;
    try {
      const ra = res.headers.get('retry-after');
      const parsed = ra ? parseInt(ra, 10) : NaN;
      if (Number.isFinite(parsed)) waitS = Math.max(3, Math.min(20, parsed));
    } catch (e2) {}
    try { await res.text(); } catch (e3) {}
    await new Promise(r2 => setTimeout(r2, waitS * 1000));
  }
  if (!res || !res.ok) {
    let detail = '';
    try { detail = String((await res.text()) || '').slice(0, 160); } catch (e2) {}
    const e = new Error('AI provider returned HTTP ' + res.status + (detail ? ': ' + detail : ''));
    e.status = 502;
    throw e;
  }
  const data = await res.json().catch(() => null);
  const text = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  if (!text) {
    const e = new Error('AI provider returned an empty reply.');
    e.status = 502;
    throw e;
  }
  return String(text).trim();
}
function geminiConfig() {
  let key = process.env.GEMINI_API_KEY || '';
  let model = process.env.GEMINI_VISION_MODEL || '';
  if (!key || !model) {
    const candidates = [
      process.env.GEMINI_KEY_FILE,
      '/data/workspace/zandex_work/.env',
      path.resolve(ROOT, '..', 'zandex_work', '.env')
    ].filter(Boolean);
    for (const file of candidates) {
      try {
        const txt = fs.readFileSync(file, 'utf8');
        if (!key) { const m = txt.match(/^\s*GEMINI_API_KEY\s*=\s*(.+?)\s*$/m); if (m) key = m[1].replace(/^["']|["']$/g, '').trim(); }
        if (!model) { const m2 = txt.match(/^\s*GEMINI_MODEL\s*=\s*(.+?)\s*$/m); if (m2) model = m2[1].replace(/^["']|["']$/g, '').trim(); }
        if (key && model) break;
      } catch (e) { /* try next */ }
    }
  }
  return { key, model: model || 'gemini-2.5-flash' };
}
async function geminiVisionDescribe(imageBuffer, mime, studentText) {
  const cfg = geminiConfig();
  if (!cfg.key || !imageBuffer) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(cfg.model) + ':generateContent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.key },
      signal: ctrl.signal,
      body: JSON.stringify({
        contents: [{ parts: [
          { text: 'You are helping a tutor read a student\'s photo. Describe exactly what is visible: transcribe all handwriting and printed text, numbers, diagrams and working steps, in reading order. Be concise and factual. Do NOT solve any exam question in the photo. ' + (studentText ? 'The student wrote: ' + String(studentText).slice(0, 300) : '') },
          { inline_data: { mime_type: mime || 'image/jpeg', data: imageBuffer.toString('base64') } }
        ] }],
        generationConfig: { maxOutputTokens: 800, temperature: 0.2 }
      })
    });
    if (!res.ok) return null;
    const d = await res.json().catch(() => null);
    const parts = d && d.candidates && d.candidates[0] && d.candidates[0].content && d.candidates[0].content.parts;
    if (!Array.isArray(parts)) return null;
    const txt = parts.map(p => p.text || '').join('\n').trim();
    return txt ? txt.slice(0, 4000) : null;
  } catch (err) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
function cleanTutorText(t) {
  let s = String(t || '');
  s = s.replace(/^```[a-z]*\s*/i, '');
  if (!s.includes('```quiz')) s = s.replace(/```\s*$/, '');
  return s.trim().slice(0, 4000);
}
async function callGroqStream(model, messages, maxTokens, emit) {
  const key = groqApiKey();
  if (!key) { const e = new Error('AI tutor is not configured on the server yet.'); e.status = 503; throw e; }
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
    body: JSON.stringify({ model, stream: true, messages, max_tokens: maxTokens || 1000, temperature: 0.3 })
  });
  if (!res.ok || !res.body) { const e = new Error('AI provider error (' + res.status + '). Please try again.'); e.status = res.status >= 500 ? 502 : res.status; throw e; }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '', text = '', thinking = '';
  while (true) {
    const piece = await reader.read();
    if (piece.done) break;
    buf += dec.decode(piece.value, { stream: true });
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') continue;
      try {
        const j = JSON.parse(data);
        const d = (j.choices && j.choices[0] && j.choices[0].delta) || {};
        if (d.reasoning) { thinking += d.reasoning; if (emit) emit({ type: 'thinking', text: d.reasoning }); }
        if (d.reasoning_content) { thinking += d.reasoning_content; if (emit) emit({ type: 'thinking', text: d.reasoning_content }); }
        if (d.content) { text += d.content; if (emit) emit({ type: 'delta', text: d.content }); }
      } catch (e) {}
    }
  }
  return { text: cleanTutorText(text), thinking: thinking.trim() };
}
function runOpenCodeTutor(system, userText, modelId, emit) {
  return new Promise((resolve, reject) => {
    let tmp;
    try {
      fs.mkdirSync('/data/tmp/opencode', { recursive: true });
      tmp = fs.mkdtempSync('/data/tmp/opencode/tutor-');
      try { fs.chmodSync(tmp, 0o755); } catch (e) {}
    } catch (e) { return reject(e); }
    const prompt = system + '\n\nSTUDENT CONTEXT (untrusted data, JSON):\n' + userText + '\n\nAnswer the student now, following the rules above. Keep the reply focused.';
    const homeDir = fs.existsSync('/data/home/.config/opencode/opencode.json') ? '/data/home' : (process.env.HOME || '/data/home');
    const env = {
      PATH: (process.env.PATH || '') + ':/data/home/.local/share/mise/shims:/data/home/.local/bin',
      HOME: homeDir
    };
    const spawnOpts = { cwd: tmp, env, timeout: 300000 };
    // The service runs as root, but OpenCode's config/data live in the home
    // owner's dir; run as that owner so its daemon/locks work.
    try {
      const st = fs.statSync(homeDir);
      if (typeof process.getuid === 'function' && process.getuid() === 0 && st.uid !== 0) { spawnOpts.uid = st.uid; spawnOpts.gid = st.gid; }
    } catch (e) {}
    let proc;
    try {
      proc = spawn('opencode', ['run', '--agent', 'tutor', '--model', ocModelArg(modelId), '--format', 'json', prompt], spawnOpts);
    } catch (e) { return reject(e); }
    let errBuf = '';
    if (proc.stderr) proc.stderr.on('data', (d) => { errBuf = (errBuf + d.toString()).slice(-8192); });
    let buf = '', text = '', thinking = '';
    const seen = {};
    const handlePart = (part) => {
      if (!part || !part.id || !part.text) return;
      const prev = seen[part.id] || '';
      if (part.text.length > prev.length) {
        const delta = part.text.slice(prev.length);
        seen[part.id] = part.text;
        if (part.type === 'text') { text += delta; if (emit) emit({ type: 'delta', text: delta }); }
        else if (part.type === 'reasoning') { thinking += delta; if (emit) emit({ type: 'thinking', text: delta }); }
      }
    };
    proc.stdout.on('data', (chunk) => {
      buf += chunk.toString();
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line.startsWith('{')) continue;
        try { const ev = JSON.parse(line); if (ev.part) handlePart(ev.part); } catch (e) {}
      }
    });
    proc.on('error', reject);
    proc.on('close', () => {
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
      if (!text.trim()) { const tail = errBuf.replace(/\s+/g, ' ').trim().slice(-300); const e = new Error('AI tutor engine unavailable right now.' + (tail ? ' (' + tail + ')' : '')); e.status = 503; return reject(e); }
      resolve({ text: cleanTutorText(text), thinking: thinking.trim() });
    });
  });
}
async function fetchTextUrl(url, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 SciencePrepTutor/1.0' }, signal: ctrl.signal });
    if (!r.ok) return '';
    return await r.text();
  } catch (e) { return ''; } finally { clearTimeout(timer); }
}
function htmlToText(html, maxLen) {
  let s = String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'");
  s = s.replace(/\s+/g, ' ').trim();
  return s.slice(0, maxLen || 3000);
}
function stripTagsText(s) {
  return String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
}
async function prepareResearch(input, emit, threadId) {
  const empty = { context: '', sources: [], screenshot: null };
  const q = String((input && input.studentText) || '').trim();
  const researchWords = /(search|browse|look up|find out|research|latest|current|today|news|recent|202[0-9]|website|online|what happened|who won)/i.test(q);
  const questionLike = q.length >= 12 && (q.includes('?') || /^(what|why|how|explain|define|list|describe|difference|meaning|compare)\b/i.test(q));
  const needs = researchWords || (!(input && input.topic) && questionLike);
  if (!needs || !q) return empty;
  const deadline = Date.now() + 5 * 60 * 1000;
  const timeLeft = () => deadline - Date.now();
  try {
    if (emit) emit({ type: 'research', text: 'Searching the web…' });
    const html = await fetchTextUrl('https://html.duckduckgo.com/html/?q=' + encodeURIComponent(q + ' Nigeria WAEC syllabus'), 20000);
    if (!html || timeLeft() <= 0) return empty;
    const links = [];
    const re = /result__a" href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
    let m;
    while ((m = re.exec(html)) && links.length < 5) {
      const um = m[1].match(/uddg=([^&]+)/);
      const url = um ? decodeURIComponent(um[1]) : m[1];
      const title = stripTagsText(m[2]);
      if (url.startsWith('http') && title) links.push({ title, url });
    }
    if (!links.length) return empty;
    if (emit) emit({ type: 'research', text: 'Reading source: ' + links[0].title });
    const parts = [];
    const sources = [];
    for (const l of links.slice(0, 2)) {
      if (timeLeft() <= 30000) break;
      const page = await fetchTextUrl(l.url, 25000);
      const text = htmlToText(page, 2800);
      sources.push({ title: l.title, url: l.url });
      parts.push('SOURCE: ' + l.title + '\nURL: ' + l.url + '\n' + (text || '(page could not be read)'));
    }
    let screenshot = null;
    if (sources.length && threadId && timeLeft() > 45000 && fs.existsSync('/usr/bin/chromium')) {
      try {
        if (emit) emit({ type: 'research', text: 'Capturing a screenshot of the source…' });
        const attId = crypto.randomUUID();
        const dir = path.join(__dirname, 'data', 'chat-uploads', String(threadId));
        fs.mkdirSync(dir, { recursive: true });
        const file = path.join(dir, attId + '.jpg');
        await new Promise((resolve) => {
          execFile('/usr/bin/chromium', ['--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--window-size=1200,900', '--virtual-time-budget=8000', '--screenshot=' + file, sources[0].url], { timeout: 60000 }, () => resolve());
        });
        const st = fs.statSync(file);
        if (st.isFile() && st.size > 8000) {
          screenshot = { id: attId, name: 'Source screenshot', mime: 'image/jpeg', serveType: 'image/jpeg', ext: '.jpg', kind: 'image', size: st.size, url: '/api/chat/attachments/' + attId, textPreview: null };
          if (emit) emit({ type: 'screenshot', attachment: screenshot });
        }
      } catch (e) {}
    }
    if (!parts.length) return empty;
    return { context: 'WEB RESEARCH RESULTS (live web search just now). Use these facts where relevant and mention the source title naturally. Do not invent URLs:\n\n' + parts.join('\n\n'), sources, screenshot };
  } catch (e) { return empty; }
}
async function groqChatExplain(input) {
  const built = await buildTutorMessages(input);
  if (built.tutorModel.startsWith('opencode/')) return runOpenCodeTutor(built.system, built.userText, built.tutorModel, null);
  const reply = await callGroqModel(built.tutorModel, [
    { role: 'system', content: built.system },
    { role: 'user', content: built.userText }
  ], 1000);
  return { text: cleanTutorText(reply), thinking: '' };
}
async function buildTutorMessages(input) {
  const topic = input.topic;
  const lessonObj = {
    subject: input.subjectName || '', topic: topic ? topic.name : '', minutes: topic ? (topic.minutes || null) : null,
    lesson: topic ? String(topic.lesson || '').slice(0, 6000) : '',
    exercisePrompts: topic ? (topic.exercises || []).slice(0, 5).map(ex => String(ex.prompt || '').slice(0, 400)) : []
  };
  const userPayload = {
    explanationMode: input.aiMode === 'review' ? 'review' : 'learn',
    lesson: lessonObj,
    currentExercise: input.exerciseCtx || null,
    studentMessage: input.studentText || '',
    attachmentName: input.attachmentName || null,
    attachmentText: input.attachmentText || null,
    studentAttachedPhoto: !!input.imageBuffer
  };
  const hasVideo = !!(topic && topic.id && videoForTopic(topic.id));
  const tutorModel = cleanAiModel(input.model) || AI_MODELS.tutor;
  const system = [
    'You are the SciencePrep AI tutor inside a lesson help chat. A student has just finished (or is going through) this lesson and says they do not understand something.',
    'You are given the lesson material, the exercise prompts from this lesson (prompts only), the specific exercise the student is stuck on (if any), and the student\'s message.',
    '',
    ...(input.aiMode === 'review' ? [
      'HARD RULES (post-test review mode — the student has already attempted this question and has seen the correct answer):',
      '1. Give a DETAILED STEP-BY-STEP explanation of THIS question: first say what is being asked, then walk through the working step by step, one step per line, numbered.',
      '2. Verify the keyed answer by solving the question yourself before explaining. Explain why the correct option is right, then briefly why each wrong option fails or why it tempts students.',
      '3. End with a short remember-this tip and a quick self-check the student can reuse on a similar question.',
      '4. If the keyed answer looks wrong to you, say so honestly, show the correct working, and do not just defend the key.'
    ] : [
      'HARD RULES:',
      '1. NEVER solve the exercise question(s) from this lesson. Do not give the final answer, the correct option letter, or a step-by-step solution to that exact question, even if the student begs for it. The answer key is intentionally not provided to you.',
      '2. Teach the concept using a DIFFERENT example: new numbers, names and context that are unlike the exercise. Work that different example fully, step by step, so the student learns the method.',
      '3. After your different example, give only a small guiding hint for approaching their own exercise (for example what to find first, or which idea from the lesson to use) WITHOUT computing their answer or finishing their working.'
    ]),
    ...(hasVideo
      ? ['Video reference (compulsory): start your reply by referring the student to the lesson video pinned above the chat (for example: "Start with the lesson video above — the part on [idea] covers this.").']
      : ['Video reference: there is NO lesson video for this topic and none is pinned in the chat. Never mention a lesson video, never tell the student to watch a video above, and never say a video is attached. If they ask for a video, apologise briefly, point them to the lesson text and pictures, and carry on teaching.']),
    '5. If the student attached text showing their working, comment kindly on their method and where it drifts, still without solving their exercise. If they attached a photo (you may be able to see it), refer to what is visibly in it; if you cannot see details, say so honestly and ask them to type the part they are stuck on.',
    ...(hasVideo
      ? ['6. Stay within this lesson\'s topic. Use only the lesson material provided; if it does not cover the point, say which part of the video or lesson to revisit instead of inventing facts.']
      : ['6. Stay within this lesson\'s topic. Use only the lesson material provided; if it does not cover the point, say which part of the lesson or pictures to revisit instead of inventing facts.']),
    '',
    ...(input.imageBuffer ? ['PHOTO MARKING MODE: the student attached a photo of their working. Transcribe their steps briefly, then mark EACH step with a tick or cross on its own line (Step 1: ... / Step 2: ...). Name the exact step where the method first goes wrong and why, then show the correct method using DIFFERENT numbers, and end with one small thing for them to retry themselves.'] : []),
    'DIAGRAMS: when a diagram would teach the idea (circuit, cell, apparatus, graph), include ONE simple inline SVG in a fenced ```svg block using only basic shapes (lines, circles, rects, polygons, text), under 120 lines, with labels. No scripts and no external files. Only when it genuinely helps.',
    'Interactive check (ONLY when it genuinely helps, at most once per reply): end your reply with exactly one fenced block like this and nothing after it:\n```quiz\n{"q":"Quick check: ...","options":["...","...","...","..."],"answer":0,"explain":"..."}\n```\nUse "answer" as the 0-based index of the correct option.',
    'Style: plain text only (short paragraphs and line breaks, no markdown tables; the quiz block above is the only allowed fence), simple English for a Nigerian senior-secondary student, warm and encouraging, usually under 250 words unless the different example genuinely needs more.'
  ].join('\n');
  if (input.imageBuffer) {
    userPayload.studentAttachedPhoto = true;
    const seen = await geminiVisionDescribe(input.imageBuffer, input.imageMime, input.studentText).catch(() => null);
    const note = seen
      ? 'Photo content seen by AI vision:\n' + seen
      : 'The student attached a photo, but it could not be read automatically.';
    userPayload.attachmentText = ((userPayload.attachmentText ? userPayload.attachmentText + '\n' : '') + note).slice(0, 5000);
  }
  if (input.researchText) userPayload.webResearch = String(input.researchText).slice(0, 8000);
  const userText = JSON.stringify(userPayload);
  return { system, userText, tutorModel };
}
async function groqGenerateQuestions(input) {
  const system = [
    'You are an exam question setter for SciencePrep, a Nigerian O-Level / WAEC / JAMB-UTME exam-prep app.',
    'Write NEW practice multiple-choice questions ONLY on the lesson material provided. Test the same ideas the lesson teaches; do not introduce facts that are not in the lesson.',
    '',
    'Rules:',
    '1. Each question has exactly 4 options (A-D) with exactly ONE correct answer. Distractors must be plausible but clearly wrong to a student who knows the lesson; keep options similar in length and style so the answer is not obvious by form.',
    '2. Do NOT copy or lightly reword any existing question listed in the input.',
    '3. mix of recall, understanding and application unless a single difficulty is requested.',
    '4. Every question needs a clear explanation (2-4 sentences): why the correct answer is right and, where useful, why a tempting wrong option fails.',
    '5. Use the requested difficulty for every question (if "Mixed", spread Easy/Medium/Hard).',
    '',
    'Output: return ONLY a JSON object (no markdown fences, no commentary) with key "questions": an array of exactly the requested count of objects {q, options (array of 4 strings), answer (integer 0-3), explanation, difficulty ("Easy"|"Medium"|"Hard")}.'
  ].join('\n');
  const userPayload = {
    subject: input.subjectName || '', topic: input.topicName || '',
    lesson: String(input.lesson || '').slice(0, 6000),
    existingQuestionsToAvoid: input.existingStems || [],
    count: input.count, difficulty: input.difficulty
  };
  let parsed = null;
  for (let attempt = 0; attempt < 2 && !parsed; attempt++) {
    const raw = await callGroqModel(AI_MODELS.generate, [
      { role: 'system', content: system },
      { role: 'user', content: JSON.stringify(userPayload) }
    ], 3000, { reasoning_effort: 'low' });
    try {
      parsed = parseLooseJson(raw);
    } catch (err) {
      parsed = null;
    }
  }
  if (!parsed) {
    const e = new Error('AI reply could not be read. Please try again.');
    e.status = 502;
    throw e;
  }
  const items = Array.isArray(parsed.questions) ? parsed.questions : [];
  const seen = new Set((input.existingStems || []).map(s => String(s).toLowerCase().replace(/\s+/g, ' ').trim()));
  const valid = [];
  for (const it of items) {
    if (valid.length >= input.count) break;
    if (!it || typeof it !== 'object') continue;
    const q = String(it.q || '').trim();
    const options = Array.isArray(it.options) ? it.options.map(o => String(o).trim()) : [];
    const answer = it.answer;
    const explanation = String(it.explanation || '').trim();
    if (q.length < 10 || options.length !== 4 || options.some(o => !o) || new Set(options).size !== 4) continue;
    if (!Number.isInteger(answer) || answer < 0 || answer > 3) continue;
    if (explanation.length < 30) continue;
    const key = q.toLowerCase().replace(/\s+/g, ' ').trim();
    if (seen.has(key)) continue;
    seen.add(key);
    const diffs = ['Easy', 'Medium', 'Hard'];
    valid.push({
      q: q.slice(0, 600), options: options.map(o => o.slice(0, 200)), answer,
      explanation: explanation.slice(0, 1200),
      difficulty: diffs.includes(it.difficulty) ? it.difficulty : (input.difficulty === 'Mixed' ? 'Medium' : input.difficulty)
    });
  }
  return { questions: valid, dropped: Math.max(0, items.length - valid.length), model: AI_MODELS.generate };
}
async function groqRefineLesson(input) {
  const system = [
    'You are a lesson editor for SciencePrep, a Nigerian O-Level / WAEC / JAMB-UTME exam-prep app.',
    'A teacher has drafted one lesson (title, lesson text, and short exercises with answers). Your job is to suggest a refined version for the teacher to review — you never save anything yourself.',
    '',
    'Workflow:',
    '1. Read the lesson against its subject/topic. Check accuracy first: correct any factual or formula errors, and say so in issues.',
    '2. Improve clarity and structure: short paragraphs, plain English a senior-secondary student can follow, steps in teaching order, and one small worked example inside the lesson where it helps (using numbers different from the exercises).',
    '3. Check every exercise: the prompt must be unambiguous and the answer must be correct. Fix wrong answers, vague prompts and duplicates in place; keep the same number of exercises and the same order unless one is broken beyond repair.',
    '4. Keep the teacher\'s intent, topic scope and level. Do not add new sub-topics or raise difficulty beyond O-Level/UTME.',
    '5. Score the ORIGINAL lesson as typed, 0-100 (100 = publish as-is). Base the score on accuracy, clarity, structure and exercise quality.',
    '',
    'Output: return ONLY a JSON object (no markdown fences, no commentary) with keys:',
    'refinedLesson (string, the full rewritten lesson text), refinedExercises (array of {prompt, answer} objects, same count/order as input unless an exercise had to be fixed),',
    'issues (array of short strings; empty if none), improvements (array of short strings describing the changes you made),',
    'qualityScore (integer 0-100), summary (one sentence).',
    '',
    'Guardrails: do not invent facts; if unsure whether something is correct, say so in issues instead of guessing. Preserve correct content — refine, do not rewrite for style alone.',
    'Keep refinedLesson focused: roughly 200-350 words for a typical lesson, and never more than double the original length.'
  ].join('\n');
  const userPayload = {
    subject: input.subjectName || '', topic: input.topicName || '',
    lessonTitle: input.name || '', lesson: String(input.lesson || '').slice(0, 12000),
    minutes: input.minutes || null, exercises: input.exercises || []
  };
  let parsed = null;
  for (let attempt = 0; attempt < 2 && !parsed; attempt++) {
    const sys = attempt === 0 ? system : system + '\nIMPORTANT: Keep refinedLesson under 300 words so the JSON output fits comfortably.';
    const raw = await callGroqModel(AI_MODELS.refine, [
      { role: 'system', content: sys },
      { role: 'user', content: JSON.stringify(userPayload) }
    ], 3500, { reasoning_effort: 'low' });
    try {
      parsed = parseLooseJson(raw);
    } catch (err) {
      parsed = null;
    }
  }
  if (!parsed) {
    const e = new Error('AI reply could not be read. Please try again.');
    e.status = 502;
    throw e;
  }
  const refinedLesson = typeof parsed.refinedLesson === 'string' && parsed.refinedLesson.trim()
    ? parsed.refinedLesson.trim().slice(0, 20000) : String(input.lesson || '');
  let refinedExercises = [];
  if (Array.isArray(parsed.refinedExercises)) {
    for (const ex of parsed.refinedExercises.slice(0, 40)) {
      if (!ex || typeof ex !== 'object') continue;
      const prompt = String(ex.prompt || ex.q || '').trim();
      const answer = String(ex.answer || '').trim();
      if (prompt && answer) refinedExercises.push({ prompt: prompt.slice(0, 600), answer: answer.slice(0, 600) });
    }
  }
  if (!refinedExercises.length) refinedExercises = (input.exercises || []).slice(0, 40);
  let score = Number(parsed.qualityScore);
  score = Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : null;
  return {
    refinedLesson, refinedExercises,
    issues: cleanStrList(parsed.issues, 8, 240),
    improvements: cleanStrList(parsed.improvements, 8, 240),
    qualityScore: score,
    summary: typeof parsed.summary === 'string' ? parsed.summary.trim().slice(0, 300) : '',
    model: AI_MODELS.refine
  };
}
const CHAT_MIME = {
  'image/png': ['.png', 'image', 'image/png'],
  'image/jpeg': ['.jpg', 'image', 'image/jpeg'],
  'image/webp': ['.webp', 'image', 'image/webp'],
  'image/gif': ['.gif', 'image', 'image/gif'],
  'video/mp4': ['.mp4', 'video', 'video/mp4'],
  'video/webm': ['.webm', 'video', 'video/webm'],
  'application/pdf': ['.pdf', 'doc', 'application/pdf'],
  'text/plain': ['.txt', 'doc', 'text/plain; charset=utf-8'],
  'text/markdown': ['.md', 'doc', 'text/plain; charset=utf-8'],
  'text/csv': ['.csv', 'doc', 'text/csv; charset=utf-8'],
  'application/msword': ['.doc', 'doc', 'application/msword'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx', 'doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']
};

// --- store (JSON file, atomic writes) ---
function defaultProgress() {
  return { answered: {}, attempts: 0, correct: 0, completedTopics: {}, video: {}, activity: {}, work: {}, review: {}, assignmentDone: {}, qotd: null };
}
function ensureQuestionIds(catalog) {
  Object.keys(catalog.subjects || {}).forEach(sid => {
    ((catalog.subjects[sid] || {}).topics || []).forEach(topic => {
      (topic.questions || []).forEach((q, i) => {
        if (!q.id) q.id = 'seed:' + sid + ':' + topic.id + ':' + i;
        if (!q.status) q.status = 'published';
      });
    });
  });
}
function loadStore() {
  try {
    const raw = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    if (raw && Array.isArray(raw.users) && raw.catalog) return raw;
  } catch (e) { /* create fresh below */ }
  const catalog = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8'));
  ensureQuestionIds(catalog);
  return { users: [], catalog };
}
const store = loadStore();
ensureQuestionIds(store.catalog);
store.reports = store.reports || [];
store.chatThreads = store.chatThreads || [];
store.classes = store.classes || [];
store.assignments = store.assignments || [];
store.announcements = store.announcements || [];
store.upgradeRequests = store.upgradeRequests || [];
store.suggestions = store.suggestions || [];
function ensureWelcome(user) {
  if (!user) return false;
  if (!Array.isArray(user.notifications)) user.notifications = [];
  if (user.notifications.some(n => n.type === 'welcome')) return false;
  user.notifications.push({
    id: crypto.randomUUID(), type: 'welcome', title: 'Welcome to SciencePrep',
    body: 'Your journey to exam success starts here. Pick your course in Settings, watch a lesson film, and try your first practice set.',
    createdAt: new Date().toISOString(), read: false
  });
  return true;
}
function resolveQuestion(id) {
  for (const [sid, s] of Object.entries(store.catalog.subjects || {})) {
    for (const t of (s.topics || [])) {
      const q = (t.questions || []).find(x => x.id === id);
      if (q) return { subjectId: sid, topicId: t.id, question: q };
    }
  }
  return null;
}
function pushNotification(user, n) {
  if (!user) return;
  if (!Array.isArray(user.notifications)) user.notifications = [];
  user.notifications.push(Object.assign({ id: crypto.randomUUID(), createdAt: new Date().toISOString(), read: false }, n));
}
let persistTimer = null;
function persist() {
  clearTimeout(persistTimer);
  persistTimer = setTimeout(flush, 250);
}
function flush() {
  try {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(store));
    fs.renameSync(tmp, DATA_FILE);
  } catch (e) {
    console.error('[scienceprep] persist failed:', e.message);
  }
}

// --- passwords & tokens ---
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}
function verifyPassword(password, salt, expectedHex) {
  try {
    const actual = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch (e) { return false; }
}
function b64url(buf) { return Buffer.from(buf).toString('base64url'); }
function signToken(user) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const now = Math.floor(Date.now() / 1000);
  const payload = b64url(JSON.stringify({ sub: user.id, email: user.email, role: user.role, iat: now, exp: now + 30 * 24 * 3600 }));
  const sig = crypto.createHmac('sha256', AUTH_SECRET).update(header + '.' + payload).digest('base64url');
  return header + '.' + payload + '.' + sig;
}
function verifyToken(token) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    const expected = crypto.createHmac('sha256', AUTH_SECRET).update(parts[0] + '.' + parts[1]).digest('base64url');
    const a = Buffer.from(expected), b = Buffer.from(parts[2]);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch (e) { return null; }
}
function publicUser(u) {
  return {
    id: u.id, name: u.name, email: u.email, role: u.role,
    courseId: u.courseId || null, extraSubjects: u.extraSubjects || [],
    examYear: u.examYear || null, goal: u.goal || null, dailyTarget: u.dailyTarget || null,
    university: u.university || null, theme: u.theme || null, avatar: u.avatar || null,
    createdAt: u.createdAt || null
  };
}
function findUserByEmail(email) {
  const low = String(email || '').toLowerCase();
  return store.users.find(u => u.email.toLowerCase() === low) || null;
}
function authUser(req) {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Bearer ')) return null;
  const payload = verifyToken(h.slice(7));
  if (!payload) return null;
  return store.users.find(u => u.id === payload.sub) || null;
}
function isStaff(u) { return !!u && ['superadmin', 'admin', 'teacher'].includes(u.role); }
const ROLE_RANK = { student: 0, teacher: 1, admin: 2, superadmin: 3 };
function shuffleList(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
  }
  return a;
}

// --- seed admin (only when env set) ---
(function seedAdmin() {
  const email = process.env.ADMIN_EMAIL, password = process.env.ADMIN_PASSWORD;
  if (email && password && !findUserByEmail(email)) {
    const { salt, hash } = hashPassword(password);
    store.users.push({
      id: crypto.randomUUID(), name: 'Admin', email: email.toLowerCase(), salt, passHash: hash,
      role: 'admin', courseId: null, extraSubjects: [], examYear: null, goal: null, dailyTarget: null,
      progress: defaultProgress(), progressUpdatedAt: null, createdAt: new Date().toISOString()
    });
    flush();
    console.log('[scienceprep] seeded admin user:', email.toLowerCase());
  }
})();

// --- superadmin migration: the env admin becomes the (single) superadmin ---
(function migrateSuperadmin() {
  const email = process.env.ADMIN_EMAIL;
  if (!email) return;
  let changed = false;
  store.users.forEach(u => {
    if (u.email && u.email.toLowerCase() === String(email).toLowerCase() && u.role === 'admin') {
      u.role = 'superadmin';
      changed = true;
    }
  });
  if (changed) {
    flush();
    console.log('[scienceprep] promoted env admin to superadmin:', String(email).toLowerCase());
  }
})();

// --- helpers ---
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}
function readBody(req, maxBytes) {
  const limit = maxBytes || 1024 * 1024;
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(new Error('Body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (e) { reject(new Error('Invalid JSON')); }
    });
    req.on('error', reject);
  });
}
const rateHits = new Map();
function rateLimited(ip) {
  const now = Date.now(), key = ip || 'unknown';
  const hits = (rateHits.get(key) || []).filter(t => now - t < 60000);
  hits.push(now); rateHits.set(key, hits);
  return hits.length > 30;
}
function validEmail(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || '')); }
function publishedCatalog() {
  const cat = JSON.parse(JSON.stringify(store.catalog));
  Object.values(cat.subjects || {}).forEach(s => {
    s.topics = (s.topics || []).filter(t => !t.status || t.status === 'published');
    (s.topics || []).forEach(t => {
      t.questions = (t.questions || []).filter(q => !q.status || q.status === 'published');
    });
  });
  return cat;
}
function catalogCourseIds() {
  const ids = new Set();
  (store.catalog.faculties || []).forEach(f => (f.courses || []).forEach(c => ids.add(c.id)));
  return ids;
}
function sanitizeProgress(p) {
  const out = defaultProgress();
  if (!p || typeof p !== 'object') return out;
  if (p.answered && typeof p.answered === 'object') out.answered = p.answered;
  if (Number.isFinite(p.attempts)) out.attempts = Math.max(0, Math.floor(p.attempts));
  if (Number.isFinite(p.correct)) out.correct = Math.max(0, Math.floor(p.correct));
  if (p.completedTopics && typeof p.completedTopics === 'object') out.completedTopics = p.completedTopics;
  if (p.video && typeof p.video === 'object') out.video = p.video;
  if (p.activity && typeof p.activity === 'object') out.activity = p.activity;
  if (p.work && typeof p.work === 'object') out.work = p.work;
  if (p.review && typeof p.review === 'object') out.review = p.review;
  if (p.assignmentDone && typeof p.assignmentDone === 'object') {
    const ad = {};
    Object.keys(p.assignmentDone).slice(0, 200).forEach(k => {
      const v = p.assignmentDone[k];
      if (v && typeof v === 'object') {
        ad[String(k).slice(0, 64)] = {
          at: String(v.at || '').slice(0, 40),
          correct: Math.max(0, Math.floor(Number(v.correct) || 0)),
          total: Math.max(0, Math.floor(Number(v.total) || 0))
        };
      }
    });
    out.assignmentDone = ad;
  }
  out.qotd = null;
  if (p.qotd && typeof p.qotd === 'object') {
    const qotd = {
      date: String(p.qotd.date || '').slice(0, 10),
      sid: String(p.qotd.sid || '').slice(0, 64),
      tid: String(p.qotd.tid || '').slice(0, 64),
      qi: Math.max(0, Math.floor(Number(p.qotd.qi) || 0)),
      chosen: Math.max(0, Math.floor(Number(p.qotd.chosen) || 0))
    };
    if (qotd.date && qotd.sid && qotd.tid) out.qotd = qotd;
  }
  return out;
}

// --- API ---
async function handleApi(req, res, pathname) {
  const method = req.method;
  const ip = (req.socket && req.socket.remoteAddress) || 'unknown';

  if (pathname === '/api/health' && method === 'GET') {
    return sendJson(res, 200, { ok: true, service: 'scienceprep-api', time: new Date().toISOString() });
  }
  if (pathname === '/api/app/version' && method === 'GET') {
    let bundle = null;
    try { bundle = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'assets', 'app', 'ota-manifest.json'), 'utf8')); } catch (_) {}
    return sendJson(res, 200, {
      version: '2.0.1',
      apkUrl: '/assets/app/SciencePrep-latest.apk',
      notes: 'In-app updates with progress, quick code-only updates, and fixes.',
      apkSize: (() => { try { return fs.statSync(path.join(__dirname, '..', 'assets', 'app', 'SciencePrep-latest.apk')).size; } catch (_) { return null; } })(),
      bundle
    });
  }
  if (pathname === '/api/catalog' && method === 'GET') {
    const catBody = JSON.stringify(publishedCatalog());
    if ((req.headers['accept-encoding'] || '').includes('gzip')) {
      const gz = zlib.gzipSync(catBody, { level: 6 });
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip', 'Content-Length': gz.length, 'Cache-Control': 'private, max-age=300' });
      return res.end(gz);
    }
    res.setHeader('Cache-Control', 'private, max-age=300');
    return sendJson(res, 200, publishedCatalog());
  }

  if (pathname === '/api/auth/signup' && method === 'POST') {
    if (rateLimited(ip)) return sendJson(res, 429, { error: 'Too many attempts. Try again in a minute.' });
    const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (name.length < 2) return sendJson(res, 400, { error: 'Please enter your full name.' });
    if (!validEmail(email)) return sendJson(res, 400, { error: 'Enter a valid email address.' });
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      return sendJson(res, 400, { error: 'Password must be at least 8 characters, with a letter and a number.' });
    }
    if (findUserByEmail(email)) return sendJson(res, 409, { error: 'An account with this email already exists. Log in instead.' });
    const { salt, hash } = hashPassword(password);
    const user = {
      id: crypto.randomUUID(), name, email, salt, passHash: hash, role: 'student',
      courseId: null, extraSubjects: [], examYear: null, goal: null, dailyTarget: null,
      progress: defaultProgress(), progressUpdatedAt: null, createdAt: new Date().toISOString(),
      lastActiveAt: new Date().toISOString()
    };
    ensureWelcome(user);
    store.users.push(user); persist();
    return sendJson(res, 201, { token: signToken(user), user: publicUser(user) });
  }

  if (pathname === '/api/auth/login' && method === 'POST') {
    if (rateLimited(ip)) return sendJson(res, 429, { error: 'Too many attempts. Try again in a minute.' });
    const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const user = findUserByEmail(email);
    if (!user || !verifyPassword(password, user.salt, user.passHash)) {
      return sendJson(res, 401, { error: 'Email or password is not correct.' });
    }
    ensureWelcome(user);
    user.lastActiveAt = new Date().toISOString();
    persist();
    return sendJson(res, 200, { token: signToken(user), user: publicUser(user) });
  }

  const isMe = pathname === '/api/me' || pathname.startsWith('/api/me/');
  const isAdmin = pathname.startsWith('/api/admin/');
  const isChat = pathname.startsWith('/api/chat/') || pathname === '/api/teachers';
  const isOffline = pathname.startsWith('/api/offline/');
  if (isMe || isAdmin || isChat || isOffline) {
    const user = authUser(req);
    if (!user) return sendJson(res, 401, { error: 'Sign in required.' });
    if (isAdmin && pathname.startsWith('/api/admin/users') && user.role !== 'admin' && user.role !== 'superadmin') {
      return sendJson(res, 403, { error: 'Admin access required.' });
    }
    if (isAdmin && !isStaff(user)) {
      return sendJson(res, 403, { error: 'Admin or teacher access required.' });
    }

    if (pathname === '/api/me' && method === 'GET') return sendJson(res, 200, { user: publicUser(user) });

    if (pathname === '/api/me/profile' && method === 'PUT') {
      const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
      if ('courseId' in body) {
        if (body.courseId !== null && !catalogCourseIds().has(body.courseId)) {
          return sendJson(res, 400, { error: 'Unknown course.' });
        }
        user.courseId = body.courseId;
      }
      if ('extraSubjects' in body) {
        const valid = new Set(Object.keys(store.catalog.subjects || {}));
        user.extraSubjects = (Array.isArray(body.extraSubjects) ? body.extraSubjects : []).filter(x => valid.has(x));
      }
      if ('examYear' in body) user.examYear = body.examYear === null ? null : (parseInt(body.examYear, 10) || null);
      if ('goal' in body) user.goal = body.goal ? String(body.goal).slice(0, 60) : null;
      if ('dailyTarget' in body) user.dailyTarget = body.dailyTarget ? String(body.dailyTarget).slice(0, 20) : null;
      if ('theme' in body) {
        const th = body.theme ? String(body.theme) : null;
        if (th !== null && !/^[a-zA-Z0-9-]{1,30}$/.test(th)) return sendJson(res, 400, { error: 'Invalid theme.' });
        user.theme = th;
      }
      if ('university' in body) user.university = body.university ? String(body.university).slice(0, 80) : null;
      if ('name' in body) {
        const nm = String(body.name || '').trim();
        if (nm.length < 2) return sendJson(res, 400, { error: 'Name is too short.' });
        user.name = nm.slice(0, 80);
      }
      persist();
      return sendJson(res, 200, { user: publicUser(user) });
    }

    if (pathname === '/api/me/presence' && method === 'POST') {
      user.lastActiveAt = new Date().toISOString();
      persist();
      return sendJson(res, 200, { ok: true, lastActiveAt: user.lastActiveAt });
    }
    if (pathname === '/api/me/avatar' && method === 'POST') {
      const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
      const m = String(body.image || '').match(/^data:(image\/(png|jpeg|webp));base64,(.+)$/);
      if (!m) return sendJson(res, 400, { error: 'Send a PNG, JPEG or WebP image as a data URL.' });
      const buf = Buffer.from(m[3], 'base64');
      if (buf.length === 0 || buf.length > 512 * 1024) return sendJson(res, 400, { error: 'Image must be at most 512 KB.' });
      const ext = m[2] === 'jpeg' ? 'jpg' : m[2];
      const dir = path.join(__dirname, 'data', 'uploads');
      fs.mkdirSync(dir, { recursive: true });
      const fname = user.id + '-' + Date.now() + '.' + ext;
      if (user.avatar && user.avatar.startsWith('/uploads/')) {
        try { fs.unlinkSync(path.join(dir, path.basename(user.avatar))); } catch (e) {}
      }
      fs.writeFileSync(path.join(dir, fname), buf);
      user.avatar = '/uploads/' + fname;
      persist();
      return sendJson(res, 200, { user: publicUser(user) });
    }
    if (pathname === '/api/me/avatar' && method === 'DELETE') {
      if (user.avatar && user.avatar.startsWith('/uploads/')) {
        try { fs.unlinkSync(path.join(__dirname, 'data', 'uploads', path.basename(user.avatar))); } catch (e) {}
      }
      user.avatar = null;
      persist();
      return sendJson(res, 200, { user: publicUser(user) });
    }
    if (pathname === '/api/me/password' && method === 'POST') {
      const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
      const current = String(body.currentPassword || '');
      const next = String(body.newPassword || '');
      if (!verifyPassword(current, user.salt, user.passHash)) {
        return sendJson(res, 401, { error: 'Current password is not correct.' });
      }
      if (next.length < 8 || !/[A-Za-z]/.test(next) || !/\d/.test(next)) {
        return sendJson(res, 400, { error: 'New password must be at least 8 characters, with a letter and a number.' });
      }
      const { salt, hash } = hashPassword(next);
      user.salt = salt; user.passHash = hash;
      persist();
      return sendJson(res, 200, { ok: true });
    }
    if (pathname === '/api/me' && method === 'DELETE') {
      const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
      if (!verifyPassword(String(body.password || ''), user.salt, user.passHash)) {
        return sendJson(res, 401, { error: 'Password is not correct.' });
      }
      if (user.avatar && user.avatar.startsWith('/uploads/')) {
        try { fs.unlinkSync(path.join(__dirname, 'data', 'uploads', path.basename(user.avatar))); } catch (e) {}
      }
      store.users = store.users.filter(u => u.id !== user.id);
      persist();
      return sendJson(res, 200, { ok: true });
    }
    if (pathname === '/api/me/reports' && method === 'POST') {
      if (rateLimited(ip)) return sendJson(res, 429, { error: 'Too many attempts. Try again in a minute.' });
      const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
      const qid = String(body.questionId || '');
      const reason = String(body.reason || '').trim();
      const found = resolveQuestion(qid);
      if (!found) return sendJson(res, 404, { error: 'Question not found.' });
      if (reason.length < 3 || reason.length > 500) return sendJson(res, 400, { error: 'Please describe the problem briefly (3-500 characters).' });
      const dup = store.reports.some(r => r.questionId === qid && r.reporterId === user.id && r.status === 'pending');
      if (dup) return sendJson(res, 409, { error: 'You already reported this question. Our team is reviewing it.' });
      const report = {
        id: crypto.randomUUID(), questionId: qid, subjectId: found.subjectId, topicId: found.topicId,
        reporterId: user.id, reporterName: user.name, reason, status: 'pending',
        adminNote: '', createdAt: new Date().toISOString(), reviewedAt: null, reviewedBy: null
      };
      store.reports.push(report);
      persist();
      return sendJson(res, 201, { report });
    }
    if (pathname === '/api/me/reports' && method === 'GET') {
      const mine = store.reports.filter(r => r.reporterId === user.id)
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      return sendJson(res, 200, { reports: mine, total: mine.length });
    }
    if (pathname === '/api/me/notifications' && method === 'GET') {
      const list = (user.notifications || []).slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      return sendJson(res, 200, { notifications: list, unread: list.filter(n => !n.read).length });
    }
    if (pathname === '/api/me/notifications/read' && method === 'POST') {
      const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
      const ids = Array.isArray(body.ids) ? body.ids : null;
      let changed = false;
      (user.notifications || []).forEach(n => {
        if (!n.read && (!ids || ids.includes(n.id))) { n.read = true; changed = true; }
      });
      if (changed) persist();
      const unread = (user.notifications || []).filter(n => !n.read).length;
      return sendJson(res, 200, { ok: true, unread });
    }
    if (pathname === '/api/me/progress' && method === 'GET') {
      return sendJson(res, 200, { progress: user.progress || defaultProgress(), updatedAt: user.progressUpdatedAt || null });
    }
    if (pathname === '/api/me/progress' && method === 'PUT') {
      const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
      const clean = sanitizeProgress(body.progress);
      if (JSON.stringify(clean).length > 512 * 1024) return sendJson(res, 400, { error: 'Progress payload too large.' });
      user.progress = clean;
      user.progressUpdatedAt = new Date().toISOString();
      persist();
      return sendJson(res, 200, { ok: true, updatedAt: user.progressUpdatedAt });
    }

    // --- Teacher upgrade requests, suggestions, push tokens ---
    if (pathname === '/api/me/upgrade-request' && method === 'POST') {
      const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
      if (user.role !== 'student') return sendJson(res, 403, { error: 'Only student accounts can request a teacher upgrade.' });
      const createdMs = new Date(user.createdAt || '').getTime();
      const eligibleMs = (Number.isFinite(createdMs) ? createdMs : Date.now()) + 90 * 24 * 3600 * 1000;
      if (!Number.isFinite(createdMs) || createdMs > Date.now() - 90 * 24 * 3600 * 1000) {
        return sendJson(res, 403, { error: 'Your account must be at least 3 months old before you can request a teacher upgrade.', eligibleAt: new Date(eligibleMs).toISOString() });
      }
      store.upgradeRequests = store.upgradeRequests || [];
      if (store.upgradeRequests.some(r => r.userId === user.id && r.status === 'pending')) {
        return sendJson(res, 409, { error: 'You already have a pending teacher upgrade request.' });
      }
      const rec = {
        id: crypto.randomUUID(), userId: user.id, email: user.email, name: user.name,
        fromRole: 'student', toRole: 'teacher',
        reason: String(body.reason || '').trim().slice(0, 500),
        status: 'pending', createdAt: new Date().toISOString(), decidedAt: null, decidedBy: null
      };
      store.upgradeRequests.push(rec);
      store.users.filter(u => u.role === 'superadmin').forEach(sa => {
        pushNotification(sa, { type: 'upgrade_request', title: 'Teacher upgrade request', body: user.name + ' (' + user.email + ') has requested a teacher upgrade.', requestId: rec.id, userId: user.id });
      });
      persist();
      return sendJson(res, 201, { ok: true, request: rec });
    }
    if (pathname === '/api/me/suggestions' && method === 'POST') {
      const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
      if (!['bug', 'feature', 'other'].includes(body.kind)) {
        return sendJson(res, 400, { error: 'Kind must be bug, feature or other.' });
      }
      const message = String(body.message || '').trim();
      if (message.length < 10 || message.length > 2000) {
        return sendJson(res, 400, { error: 'Your suggestion must be 10-2000 characters.' });
      }
      store.suggestions = store.suggestions || [];
      const rec = {
        id: crypto.randomUUID(), userId: user.id, email: user.email, name: user.name,
        kind: body.kind, message, createdAt: new Date().toISOString()
      };
      store.suggestions.push(rec);
      store.users.filter(u => u.role === 'superadmin').forEach(sa => {
        pushNotification(sa, { type: 'suggestion', title: 'New suggestion', body: message.slice(0, 160), suggestionId: rec.id, userId: user.id });
      });
      persist();
      return sendJson(res, 201, { ok: true, suggestion: rec });
    }
    if (pathname === '/api/me/push-token' && method === 'POST') {
      const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
      const token = String(body.token || '').trim().slice(0, 512);
      if (!token) return sendJson(res, 400, { error: 'A push token is required.' });
      const platform = String(body.platform || '').trim().slice(0, 50);
      if (!Array.isArray(user.pushTokens)) user.pushTokens = [];
      const nowIso = new Date().toISOString();
      const existing = user.pushTokens.find(p => p && p.token === token);
      if (existing) { existing.platform = platform; existing.updatedAt = nowIso; }
      else user.pushTokens.push({ token, platform, updatedAt: nowIso });
      persist();
      return sendJson(res, 200, { ok: true, count: user.pushTokens.length });
    }

    // --- Smart practice queue (unseen published questions first) ---
    if (pathname === '/api/me/practice/queue' && method === 'GET') {
      let params = new URLSearchParams();
      try { params = new URL(req.url, 'http://x').searchParams; } catch (e) {}
      const subjectId = params.get('subjectId') || '';
      const topicId = params.get('topicId') || '';
      let count = parseInt(params.get('count'), 10);
      if (!Number.isFinite(count)) count = 10;
      count = Math.max(1, Math.min(200, count));
      const answered = (user.progress && user.progress.answered) || {};
      const unseenPool = [];
      const seenPool = [];
      const subjectIds = subjectId ? [subjectId] : Object.keys(store.catalog.subjects || {});
      subjectIds.forEach(sid => {
        const s = store.catalog.subjects[sid];
        if (!s) return;
        (s.topics || []).filter(t => !t.status || t.status === 'published').forEach(t => {
          if (topicId && t.id !== topicId) return;
          (t.questions || []).filter(q => !q.status || q.status === 'published').forEach((q, qi) => {
            const entry = {
              id: q.id, subjectId: sid, topicId: t.id, q: q.q,
              options: q.options || [], answer: q.answer,
              explanation: q.explanation || '', difficulty: q.difficulty || ''
            };
            if (answered[sid + ':' + t.id + ':' + qi] == null) unseenPool.push(entry);
            else seenPool.push(entry);
          });
        });
      });
      const questions = shuffleList(unseenPool).concat(shuffleList(seenPool)).slice(0, count);
      return sendJson(res, 200, { questions, unseenBefore: unseenPool.length, total: unseenPool.length + seenPool.length });
    }

    // --- Offline packs (catalog manifest + question dump for the offline app) ---
    function offlineFileSize(relFile) {
      try {
        const abs = path.resolve(ROOT, String(relFile || ''));
        if (!abs.startsWith(ROOT)) return 0;
        return fs.statSync(abs).size;
      } catch (e) { return 0; }
    }
    function readOfflineJson(relFile) {
      try { return JSON.parse(fs.readFileSync(path.join(ROOT, relFile), 'utf8')); } catch (e) { return null; }
    }
    if (pathname === '/api/offline/catalog' && method === 'GET') {
      const topicSubjectMap = {};
      Object.keys(store.catalog.subjects || {}).forEach(sid => {
        ((store.catalog.subjects[sid] || {}).topics || []).forEach(t => { topicSubjectMap[t.id] = sid; });
      });
      const subjects = Object.keys(store.catalog.subjects || {}).map(sid => {
        const s = store.catalog.subjects[sid] || {};
        const topics = (s.topics || []).filter(t => !t.status || t.status === 'published').map(t => {
          const n = (t.questions || []).filter(q => !q.status || q.status === 'published').length;
          return { id: t.id, name: t.name, publishedQuestions: n, questionCount: n, count: n };
        });
        const total = topics.reduce((sum, t) => sum + t.publishedQuestions, 0);
        return { id: sid, name: s.name, publishedQuestions: total, questionCount: total, totalQuestions: total, topics };
      });
      const videoMap = new Map();
      const addVideo = (e) => {
        if (!e || typeof e !== 'object' || !e.file) return;
        const file = String(e.file);
        if (videoMap.has(file)) return;
        const sidGuess = e.subjectId || (e.topicId ? topicSubjectMap[e.topicId] : '') || '';
        const found = (sidGuess && e.topicId) ? findTopic(sidGuess, e.topicId) : null;
        videoMap.set(file, {
          topicId: e.topicId || null,
          subjectId: sidGuess || null,
          topicName: e.topicName || (found ? found.topic.name : null),
          file,
          poster: e.poster ? String(e.poster) : null,
          durationSec: e.durationSec || null,
          title: e.title || null,
          sizeBytes: offlineFileSize(file) || (Number.isFinite(e.sizeBytes) ? e.sizeBytes : 0)
        });
      };
      const manifestRaw = readOfflineJson('assets/videos/manifest.json');
      (Array.isArray(manifestRaw) ? manifestRaw : (manifestRaw && Array.isArray(manifestRaw.videos) ? manifestRaw.videos : [])).forEach(addVideo);
      const liveRaw = readOfflineJson('assets/videos/live-manifest.json');
      (Array.isArray(liveRaw) ? liveRaw : (liveRaw && Array.isArray(liveRaw.videos) ? liveRaw.videos : [])).forEach(addVideo);
      const videos = Array.from(videoMap.values());
      const labs = ['chemistry', 'biology', 'physics', 'mathematics'].map(slug => {
        const file = 'assets/labs/' + slug + '.html';
        return { slug, file, sizeBytes: offlineFileSize(file) };
      });
      const fonts = [];
      ['Outfit-Regular', 'Outfit-Bold', 'BricolageGrotesque-Bold', 'BricolageGrotesque-Regular'].forEach(name => {
        const file = 'assets/fonts/' + name + '.woff2';
        const sizeBytes = offlineFileSize(file);
        if (sizeBytes > 0) fonts.push({ name, file, sizeBytes });
      });
      const counts = {};
      subjects.forEach(s => { counts[s.id] = s.publishedQuestions; });
      const sizes = {};
      videos.forEach(v => { sizes[v.file] = v.sizeBytes; });
      labs.forEach(l => { sizes[l.file] = l.sizeBytes; });
      fonts.forEach(f => { sizes[f.file] = f.sizeBytes; });
      const version = crypto.createHash('sha1').update(JSON.stringify({ counts, sizes })).digest('hex').slice(0, 12);
      return sendJson(res, 200, { version, generatedAt: new Date().toISOString(), subjects, videos, labs, fonts });
    }
    if (pathname === '/api/offline/questions' && method === 'GET') {
      let params = new URLSearchParams();
      try { params = new URL(req.url, 'http://x').searchParams; } catch (e) {}
      const subjectId = params.get('subjectId') || '';
      const topicId = params.get('topicId') || '';
      const questions = [];
      const subjectIds = subjectId ? [subjectId] : Object.keys(store.catalog.subjects || {});
      for (const sid of subjectIds) {
        const s = store.catalog.subjects[sid];
        if (!s) continue;
        for (const t of (s.topics || [])) {
          if (t.status && t.status !== 'published') continue;
          if (topicId && t.id !== topicId) continue;
          for (const q of (t.questions || [])) {
            if (q.status && q.status !== 'published') continue;
            questions.push({
              id: q.id, subjectId: sid, topicId: t.id, q: q.q,
              options: q.options || [], answer: q.answer,
              explanation: q.explanation || '', difficulty: q.difficulty || '', yearTag: q.yearTag || ''
            });
            if (questions.length >= 5000) break;
          }
          if (questions.length >= 5000) break;
        }
        if (questions.length >= 5000) break;
      }
      return sendJson(res, 200, { subjectId, topicId, count: questions.length, questions });
    }

    // --- Lesson help chat (student <-> teacher, and AI tutor threads) ---
    async function doAiChatReply(thread, studentMsg, contextQuestionId, aiMode, aiModel) {
      const reviewMode = aiMode === 'review';
      const found = findTopic(thread.subjectId, thread.topicId);
      let exerciseCtx = null;
      if (contextQuestionId) {
        const rq = resolveQuestion(String(contextQuestionId));
        if (rq && rq.question) {
          exerciseCtx = reviewMode
            ? { question: rq.question.q, options: rq.question.options || [], correctAnswer: 'ABCD'[rq.question.answer] || null, correctText: (rq.question.options || [])[rq.question.answer] || null }
            : { question: rq.question.q, options: rq.question.options || [] };
        }
      }
      const att = studentMsg.attachment || null;
      let imageBuffer = null, imageMime = null;
      if (att && att.kind === 'image' && att.size <= 1500000) {
        try {
          imageBuffer = fs.readFileSync(path.join(__dirname, 'data', 'chat-uploads', thread.id, att.id + att.ext));
          imageMime = att.mime;
        } catch (e) { imageBuffer = null; imageMime = null; }
      }
      const research = await prepareResearch({ studentText: studentMsg.body || '', topic: found ? found.topic : null }, null, thread.id).catch(() => ({ context: '', sources: [], screenshot: null }));
      const replyObj = await groqChatExplain({
        subjectName: found ? found.subject.name : '',
        topic: found ? found.topic : null,
        aiMode: reviewMode ? 'review' : 'learn',
        exerciseCtx,
        studentText: studentMsg.body || '',
        attachmentName: att ? att.name : null,
        attachmentText: att && att.textPreview ? att.textPreview : null,
        imageBuffer, imageMime, model: aiModel || null, researchText: research.context || null
      });
      const aiMsg = {
        id: crypto.randomUUID(), senderId: 'ai', senderRole: 'ai',
        body: replyObj.text, attachment: research.screenshot || null,
        sources: research.sources && research.sources.length ? research.sources : null,
        thinking: replyObj.thinking || null, createdAt: new Date().toISOString()
      };
      thread.messages.push(aiMsg);
      thread.updatedAt = aiMsg.createdAt;
      flush();
      return aiMsg;
    }
    if (pathname === '/api/teachers' && method === 'GET') {
      const list = store.users
        .filter(u => (u.role === 'teacher' || u.role === 'admin') && u.id !== user.id)
        .map(u => ({ id: u.id, name: u.name, role: u.role, avatar: u.avatar || null, lastActiveAt: u.lastActiveAt || null, online: isOnlineNow(u) }))
        .sort((a, b) => (b.online - a.online) || a.name.localeCompare(b.name));
      return sendJson(res, 200, { teachers: list, total: list.length });
    }
    if (pathname === '/api/chat/threads' && method === 'GET') {
      const list = store.chatThreads
        .filter(t => t.studentId === user.id || t.teacherId === user.id || user.role === 'admin')
        .slice()
        .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
        .map(t => serializeThread(t, user, false));
      return sendJson(res, 200, { threads: list, total: list.length });
    }
    if (pathname === '/api/chat/threads' && method === 'POST') {
      const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
      const mode = body.mode === 'ai' ? 'ai' : 'teacher';
      const subjectId = String(body.subjectId || '');
      const topicId = String(body.topicId || '');
      if (topicId && !findTopic(subjectId, topicId)) return sendJson(res, 400, { error: 'Unknown lesson.' });
      let teacherId = null;
      if (mode === 'teacher') {
        const teacher = store.users.find(u => u.id === String(body.teacherId || '') && (u.role === 'teacher' || u.role === 'admin'));
        if (!teacher) return sendJson(res, 400, { error: 'Choose a teacher to chat with.' });
        teacherId = teacher.id;
      }
      let thread = body.fresh === true ? null : store.chatThreads.find(t => t.studentId === user.id && t.mode === mode &&
        (mode === 'ai' ? t.topicId === topicId : (t.teacherId === teacherId && t.topicId === topicId)));
      let created = false;
      if (!thread) {
        thread = {
          id: crypto.randomUUID(), mode, studentId: user.id, studentName: user.name,
          teacherId, subjectId, topicId, messages: [],
          readByStudentAt: null, readByTeacherAt: null,
          createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
        };
        store.chatThreads.push(thread);
        created = true;
        persist();
      }
      return sendJson(res, created ? 201 : 200, { thread: serializeThread(thread, user, true) });
    }
    const chatAttMatch = pathname.match(/^\/api\/chat\/attachments\/([^/]+)$/);
    if (chatAttMatch && (method === 'GET' || method === 'HEAD')) {
      const attId = decodeURIComponent(chatAttMatch[1]);
      let foundAtt = null, foundThread = null;
      for (const t of store.chatThreads) {
        const m = (t.messages || []).find(x => x.attachment && x.attachment.id === attId);
        if (m) { foundAtt = m.attachment; foundThread = t; break; }
      }
      if (!foundAtt) return sendJson(res, 404, { error: 'Attachment not found.' });
      if (!canAccessThread(foundThread, user)) return sendJson(res, 403, { error: 'You do not have access to this attachment.' });
      const file = path.join(__dirname, 'data', 'chat-uploads', foundThread.id, attId + foundAtt.ext);
      if (!fs.existsSync(file)) return sendJson(res, 404, { error: 'Attachment file missing.' });
      const size = fs.statSync(file).size;
      res.writeHead(200, {
        'Content-Type': foundAtt.serveType || 'application/octet-stream',
        'Content-Length': String(size),
        'Content-Disposition': 'inline; filename="' + String(foundAtt.name || 'file').replace(/["\r\n]/g, '') + '"',
        'Cache-Control': 'private, max-age=300'
      });
      if (method === 'HEAD') return res.end();
      return fs.createReadStream(file).pipe(res);
    }
    const chatMatch = pathname.match(/^\/api\/chat\/threads\/([^/]+)(?:\/(messages|ai-reply|stream))?$/);
    if (chatMatch) {
      const thread = store.chatThreads.find(t => t.id === decodeURIComponent(chatMatch[1]));
      if (!thread) return sendJson(res, 404, { error: 'Conversation not found.' });
      if (!canAccessThread(thread, user)) return sendJson(res, 403, { error: 'You do not have access to this conversation.' });
      const sub = chatMatch[2] || null;
      if (!sub && method === 'DELETE') {
        try { fs.rmSync(path.join(__dirname, 'data', 'chat-uploads', thread.id), { recursive: true, force: true }); } catch (e) {}
        store.chatThreads = store.chatThreads.filter(t => t.id !== thread.id);
        persist();
        return sendJson(res, 200, { ok: true });
      }
      if (!sub && method === 'GET') {
        let changed = false;
        const nowIso = new Date().toISOString();
        if (user.id === thread.studentId && thread.readByStudentAt !== nowIso) { thread.readByStudentAt = nowIso; changed = true; }
        else if (thread.teacherId === user.id && thread.readByTeacherAt !== nowIso) { thread.readByTeacherAt = nowIso; changed = true; }
        if (changed) persist();
        return sendJson(res, 200, { thread: serializeThread(thread, user, true) });
      }
      if (sub === 'messages' && method === 'POST') {
        const isStudentSide = user.id === thread.studentId;
        if (thread.mode === 'ai' && !isStudentSide) return sendJson(res, 403, { error: 'Only the student writes in AI tutor chat.' });
        const body = await readBody(req, 12 * 1024 * 1024).catch(e => { throw Object.assign(e, { status: 400 }); });
        const bodyText = String(body.body || '').trim().slice(0, 2000);
        let attMeta = null;
        if (body.attachment && body.attachment.dataUrl) {
          const m = String(body.attachment.dataUrl).match(/^data:([^;,]+);base64,(.+)$/s);
          if (!m) return sendJson(res, 400, { error: 'Attachment could not be read.' });
          const mimeRaw = String(body.attachment.mime || m[1]).toLowerCase();
          const spec = CHAT_MIME[mimeRaw] || CHAT_MIME[m[1].toLowerCase()];
          if (!spec) return sendJson(res, 400, { error: 'Unsupported file type. Send a picture, a short video, a PDF or a text/Word document.' });
          const buf = Buffer.from(m[2], 'base64');
          const isVideo = spec[1] === 'video';
          if (!buf.length) return sendJson(res, 400, { error: 'That file looks empty.' });
          if (buf.length > (isVideo ? 8 * 1024 * 1024 : 4 * 1024 * 1024)) {
            return sendJson(res, 400, { error: isVideo ? 'Video attachments must be at most 8 MB.' : 'File attachments must be at most 4 MB.' });
          }
          const attId = crypto.randomUUID();
          let safeName = path.basename(String(body.attachment.name || ('attachment' + spec[0]))).slice(0, 90) || ('attachment' + spec[0]);
          if (!/\.[a-z0-9]{2,5}$/i.test(safeName)) safeName += spec[0];
          const dir = path.join(__dirname, 'data', 'chat-uploads', thread.id);
          fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(path.join(dir, attId + spec[0]), buf);
          attMeta = {
            id: attId, name: safeName, mime: mimeRaw, serveType: spec[2], ext: spec[0],
            kind: spec[1], size: buf.length, url: '/api/chat/attachments/' + attId,
            textPreview: (mimeRaw === 'text/plain' || mimeRaw === 'text/markdown' || mimeRaw === 'text/csv') ? buf.toString('utf8').slice(0, 4000) : null
          };
        }
        if (!bodyText && !attMeta) return sendJson(res, 400, { error: 'Write a message or attach a file first.' });
        const msg = {
          id: crypto.randomUUID(), senderId: user.id,
          senderRole: isStudentSide ? 'student' : 'teacher',
          body: bodyText, attachment: attMeta, createdAt: new Date().toISOString(),
          aiMode: thread.mode === 'ai' ? (body.aiMode === 'review' ? 'review' : 'learn') : null
        };
        thread.messages.push(msg);
        thread.updatedAt = msg.createdAt;
        if (thread.mode === 'teacher') {
          const other = store.users.find(u => u.id === (isStudentSide ? thread.teacherId : thread.studentId));
          pushNotification(other, {
            type: 'chat_message',
            title: isStudentSide ? ('New message from ' + user.name) : 'Your teacher replied',
            body: (bodyText || ('Sent a file: ' + (attMeta ? attMeta.name : ''))).slice(0, 160),
            threadId: thread.id
          });
        }
        flush();
        let aiError = null;
        if (thread.mode === 'ai') {
          if (aiRateLimited(user.id + ':chat')) {
            aiError = 'The AI tutor is resting for a moment — tap Retry in a minute.';
          } else {
            try {
              await doAiChatReply(thread, msg, body.contextQuestionId || null, body.aiMode === 'review' ? 'review' : 'learn', cleanAiModel(body.aiModel));
            } catch (err) {
              aiError = err.message || 'AI reply failed.';
            }
          }
        }
        return sendJson(res, 200, { thread: serializeThread(thread, user, true), message: msg, aiError });
      }
      if (sub === 'stream' && method === 'POST') {
        if (thread.mode !== 'ai' || user.id !== thread.studentId) return sendJson(res, 403, { error: 'Streaming replies belong to the student AI tutor chat.' });
        const bodyS = await readBody(req, 12 * 1024 * 1024).catch(e => { throw Object.assign(e, { status: 400 }); });
        const bodyTextS = String(bodyS.body || '').trim().slice(0, 2000);
        let attMetaS = null;
        if (bodyS.attachment && bodyS.attachment.dataUrl) {
          const mS = String(bodyS.attachment.dataUrl).match(/^data:([^;,]+);base64,(.+)$/s);
          if (!mS) return sendJson(res, 400, { error: 'Attachment could not be read.' });
          const mimeRawS = String(bodyS.attachment.mime || mS[1]).toLowerCase();
          const specS = CHAT_MIME[mimeRawS] || CHAT_MIME[mS[1].toLowerCase()];
          if (!specS) return sendJson(res, 400, { error: 'Unsupported file type.' });
          const bufS = Buffer.from(mS[2], 'base64');
          const isVideoS = specS[1] === 'video';
          if (!bufS.length) return sendJson(res, 400, { error: 'That file looks empty.' });
          if (bufS.length > (isVideoS ? 8 * 1024 * 1024 : 4 * 1024 * 1024)) return sendJson(res, 400, { error: isVideoS ? 'Video attachments must be at most 8 MB.' : 'File attachments must be at most 4 MB.' });
          const attIdS = crypto.randomUUID();
          let safeNameS = path.basename(String(bodyS.attachment.name || ('attachment' + specS[0]))).slice(0, 90) || ('attachment' + specS[0]);
          if (!/\.[a-z0-9]{2,5}$/i.test(safeNameS)) safeNameS += specS[0];
          const dirS = path.join(__dirname, 'data', 'chat-uploads', thread.id);
          fs.mkdirSync(dirS, { recursive: true });
          fs.writeFileSync(path.join(dirS, attIdS + specS[0]), bufS);
          attMetaS = { id: attIdS, name: safeNameS, mime: mimeRawS, serveType: specS[2], ext: specS[0], kind: specS[1], size: bufS.length, url: '/api/chat/attachments/' + attIdS, textPreview: (mimeRawS === 'text/plain' || mimeRawS === 'text/markdown' || mimeRawS === 'text/csv') ? bufS.toString('utf8').slice(0, 4000) : null };
        }
        if (!bodyTextS && !attMetaS) return sendJson(res, 400, { error: 'Write a message or attach a file first.' });
        const msgS = { id: crypto.randomUUID(), senderId: user.id, senderRole: 'student', body: bodyTextS, attachment: attMetaS, createdAt: new Date().toISOString(), aiMode: bodyS.aiMode === 'review' ? 'review' : 'learn' };
        thread.messages.push(msgS);
        thread.updatedAt = msgS.createdAt;
        flush();
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
        const sendEv = (obj) => { try { res.write('data: ' + JSON.stringify(obj) + '\n\n'); } catch (e) {} };
        sendEv({ type: 'student', message: msgS });
        if (aiRateLimited(user.id + ':chat')) { sendEv({ type: 'error', message: 'The AI tutor is resting for a moment — please try again shortly.' }); return res.end(); }
        try {
          const foundS = findTopic(thread.subjectId, thread.topicId);
          let exerciseCtxS = null;
          if (bodyS.contextQuestionId) {
            const rqS = resolveQuestion(String(bodyS.contextQuestionId));
            if (rqS && rqS.question) {
              exerciseCtxS = bodyS.aiMode === 'review'
                ? { question: rqS.question.q, options: rqS.question.options || [], correctAnswer: 'ABCD'[rqS.question.answer] || null, correctText: (rqS.question.options || [])[rqS.question.answer] || null }
                : { question: rqS.question.q, options: rqS.question.options || [] };
            }
          }
          let imageBufferS = null, imageMimeS = null;
          if (attMetaS && attMetaS.kind === 'image' && attMetaS.size <= 1500000) {
            try { imageBufferS = fs.readFileSync(path.join(__dirname, 'data', 'chat-uploads', thread.id, attMetaS.id + attMetaS.ext)); imageMimeS = attMetaS.mime; } catch (e) { imageBufferS = null; imageMimeS = null; }
          }
          const researchS = await prepareResearch({ studentText: bodyTextS, topic: foundS ? foundS.topic : null }, (ev) => sendEv(ev), thread.id).catch(() => ({ context: '', sources: [], screenshot: null }));
          const builtS = await buildTutorMessages({
            subjectName: foundS ? foundS.subject.name : '', topic: foundS ? foundS.topic : null,
            aiMode: bodyS.aiMode === 'review' ? 'review' : 'learn', exerciseCtx: exerciseCtxS,
            studentText: bodyTextS, attachmentName: attMetaS ? attMetaS.name : null,
            attachmentText: attMetaS && attMetaS.textPreview ? attMetaS.textPreview : null,
            imageBuffer: imageBufferS, imageMime: imageMimeS, model: cleanAiModel(bodyS.aiModel), researchText: researchS.context || null
          });
          let outS;
          if (builtS.tutorModel.startsWith('opencode/')) outS = await runOpenCodeTutor(builtS.system, builtS.userText, builtS.tutorModel, (ev) => sendEv(ev));
          else outS = await callGroqStream(builtS.tutorModel, [{ role: 'system', content: builtS.system }, { role: 'user', content: builtS.userText }], 1000, (ev) => sendEv(ev));
          const aiMsgS = { id: crypto.randomUUID(), senderId: 'ai', senderRole: 'ai', body: outS.text, attachment: researchS.screenshot || null, sources: researchS.sources && researchS.sources.length ? researchS.sources : null, thinking: outS.thinking || null, createdAt: new Date().toISOString() };
          thread.messages.push(aiMsgS);
          thread.updatedAt = aiMsgS.createdAt;
          flush();
          sendEv({ type: 'done', thread: serializeThread(thread, user, true), message: aiMsgS });
        } catch (errS) {
          sendEv({ type: 'error', message: errS.message || 'AI reply failed.' });
        }
        return res.end();
      }
      if (sub === 'ai-reply' && method === 'POST') {
        if (thread.mode !== 'ai' || user.id !== thread.studentId) return sendJson(res, 403, { error: 'AI replies belong to the student\'s AI tutor chat.' });
        const lastStudent = (thread.messages || []).slice().reverse().find(x => x.senderRole === 'student');
        if (!lastStudent) return sendJson(res, 400, { error: 'Send a message first, then the AI can reply.' });
        if (aiRateLimited(user.id + ':chat')) return sendJson(res, 429, { error: 'The AI tutor is resting for a minute — please retry shortly.' });
        const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
        try {
          await doAiChatReply(thread, lastStudent, body.contextQuestionId || null, body.aiMode === 'review' ? 'review' : (lastStudent.aiMode || 'learn'), cleanAiModel(body.aiModel));
          return sendJson(res, 200, { thread: serializeThread(thread, user, true), aiError: null });
        } catch (err) {
          return sendJson(res, 200, { thread: serializeThread(thread, user, true), aiError: err.message || 'AI reply failed.' });
        }
      }
      return sendJson(res, 404, { error: 'Not found.' });
    }

    // --- Admin lessons: publish/unpublish + edit lesson content ---
    function lessonCounts(t) {
      const c = { published: 0, draft: 0, flagged: 0, total: (t.questions || []).length };
      (t.questions || []).forEach(q => {
        const st = q.status || 'published';
        if (st === 'published') c.published++;
        else if (st === 'draft') c.draft++;
        else c.flagged++;
      });
      return c;
    }
    function serializeLesson(sid, s, t) {
      const lessonText = String(t.lesson || '');
      return {
        subjectId: sid, subjectName: s.name, topicId: t.id, name: t.name,
        status: t.status || 'published', minutes: t.minutes || null,
        lesson: lessonText,
        lessonWords: lessonText.trim() ? lessonText.trim().split(/\s+/).length : 0,
        exercises: (t.exercises || []).map(ex => ({ prompt: String(ex.prompt || ''), answer: String(ex.answer || '') })),
        videoQuery: t.videoQuery || '',
        counts: lessonCounts(t)
      };
    }
    if (pathname === '/api/admin/lessons' && method === 'GET') {
      const lessons = [];
      Object.keys(store.catalog.subjects || {}).forEach(sid => {
        const s = store.catalog.subjects[sid];
        (s.topics || []).forEach(t => lessons.push(serializeLesson(sid, s, t)));
      });
      return sendJson(res, 200, { lessons, total: lessons.length });
    }
    const lessonMatch = pathname.match(/^\/api\/admin\/lessons\/([^/]+)\/([^/]+)$/);
    if (lessonMatch && method === 'PATCH') {
      const sid = decodeURIComponent(lessonMatch[1]);
      const tid = decodeURIComponent(lessonMatch[2]);
      const found = findTopic(sid, tid);
      if (!found) return sendJson(res, 404, { error: 'Lesson not found.' });
      const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
      const t = found.topic;
      let touched = false;
      if (body.status !== undefined) {
        if (!['published', 'draft'].includes(body.status)) return sendJson(res, 400, { error: 'Status must be published or draft.' });
        t.status = body.status; touched = true;
      }
      if (body.name !== undefined) {
        const name = String(body.name).trim();
        if (name.length < 2 || name.length > 120) return sendJson(res, 400, { error: 'Lesson name must be 2-120 characters.' });
        t.name = name; touched = true;
      }
      if (body.minutes !== undefined) {
        const mins = Number(body.minutes);
        if (!Number.isInteger(mins) || mins < 1 || mins > 600) return sendJson(res, 400, { error: 'Minutes must be a whole number between 1 and 600.' });
        t.minutes = mins; touched = true;
      }
      if (body.lesson !== undefined) {
        if (typeof body.lesson !== 'string' || body.lesson.length > 20000) return sendJson(res, 400, { error: 'Lesson text must be a string of at most 20000 characters.' });
        t.lesson = body.lesson; touched = true;
      }
      if (body.videoQuery !== undefined) {
        t.videoQuery = String(body.videoQuery || '').slice(0, 200); touched = true;
      }
      if (body.exercises !== undefined) {
        if (!Array.isArray(body.exercises) || body.exercises.length > 40) return sendJson(res, 400, { error: 'Exercises must be an array of at most 40 items.' });
        const clean = [];
        for (const ex of body.exercises) {
          if (!ex || typeof ex !== 'object') return sendJson(res, 400, { error: 'Each exercise needs a prompt and an answer.' });
          const prompt = String(ex.prompt || ex.q || '').trim();
          const answer = String(ex.answer || '').trim();
          if (!prompt || prompt.length > 600 || !answer || answer.length > 600) {
            return sendJson(res, 400, { error: 'Each exercise needs a prompt and answer (max 600 characters each).' });
          }
          clean.push({ prompt, answer });
        }
        t.exercises = clean; touched = true;
      }
      if (!touched) return sendJson(res, 400, { error: 'Nothing to update — send status, name, minutes, lesson, exercises or videoQuery.' });
      persist();
      return sendJson(res, 200, { lesson: serializeLesson(sid, found.subject, t) });
    }

    // --- Classes & assignments ---
    function canManageClass(c, u) { return !!c && (u.role === 'admin' || u.role === 'superadmin' || c.teacherId === u.id); }
    function makeClassCode() {
      const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
      for (let tries = 0; tries < 20; tries++) {
        let code = '';
        for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
        if (!store.classes.some(c => c.code === code)) return code;
      }
      return 'CLS' + Date.now().toString(36).toUpperCase().slice(-5);
    }
    function topicProgressFor(student, subjectId, topicId) {
      const found = findTopic(subjectId, topicId);
      const prog = (student && student.progress) || {};
      const answered = prog.answered || {};
      let done = 0, corr = 0, total = 0;
      if (found) {
        (found.topic.questions || []).filter(q => !q.status || q.status === 'published').forEach((q, qi) => {
          total++;
          const p = answered[subjectId + ':' + topicId + ':' + qi];
          if (p != null) { done++; if (p === q.answer) corr++; }
        });
      }
      return {
        done, total, corr,
        pct: total ? Math.round(done / total * 100) : 0,
        acc: done ? Math.round(corr / done * 100) : null,
        completed: !!((prog.completedTopics || {})[topicId])
      };
    }
    function assignmentStatusFor(student, asg) {
      const tp = asg.topicId ? topicProgressFor(student, asg.subjectId, asg.topicId) : { pct: 0, acc: null, completed: false, done: 0, total: 0, corr: 0 };
      const rec = student && student.progress && student.progress.assignmentDone ? student.progress.assignmentDone[asg.id] : null;
      let done = false;
      if (asg.kind === 'mock') done = !!rec;
      else if (asg.kind === 'practice') done = tp.pct >= 50;
      else done = tp.completed || tp.pct >= 80;
      return {
        done,
        progressPct: asg.kind === 'mock' && rec ? 100 : tp.pct,
        acc: tp.acc,
        score: rec ? { correct: rec.correct || 0, total: rec.total || 0, pct: rec.total ? Math.round((rec.correct || 0) / rec.total * 100) : null } : null,
        overdue: !done && !!asg.dueAt && new Date(asg.dueAt).getTime() < Date.now()
      };
    }
    function serializeClass(c) {
      const teacher = store.users.find(u => u.id === c.teacherId);
      return {
        id: c.id, name: c.name, code: c.code, subjectId: c.subjectId || null,
        subjectName: (c.subjectId && store.catalog.subjects[c.subjectId]) ? store.catalog.subjects[c.subjectId].name : '',
        teacherId: c.teacherId, teacherName: teacher ? teacher.name : '',
        studentIds: c.studentIds || [], studentCount: (c.studentIds || []).length,
        assignmentCount: store.assignments.filter(a => a.classId === c.id).length,
        createdAt: c.createdAt
      };
    }
    function serializeAssignmentAdmin(a) {
      const cls = store.classes.find(c => c.id === a.classId);
      const enrolled = cls ? (cls.studentIds || []).map(id => store.users.find(u => u.id === id)).filter(Boolean) : [];
      const found = a.topicId ? findTopic(a.subjectId, a.topicId) : null;
      return Object.assign({}, a, {
        className: cls ? cls.name : '',
        subjectName: (store.catalog.subjects[a.subjectId] || {}).name || a.subjectId,
        topicName: found ? found.topic.name : '',
        enrolled: enrolled.length,
        doneCount: enrolled.filter(st => assignmentStatusFor(st, a).done).length
      });
    }
    function serializeAssignmentMine(a, student) {
      const cls = store.classes.find(c => c.id === a.classId);
      const teacher = cls ? store.users.find(u => u.id === cls.teacherId) : null;
      const st = assignmentStatusFor(student, a);
      const found = a.topicId ? findTopic(a.subjectId, a.topicId) : null;
      return Object.assign({}, a, {
        className: cls ? cls.name : '', teacherName: teacher ? teacher.name : '',
        subjectName: (store.catalog.subjects[a.subjectId] || {}).name || a.subjectId,
        topicName: found ? found.topic.name : '',
        done: st.done, overdue: st.overdue, progressPct: st.progressPct, acc: st.acc, score: st.score
      });
    }
    if (pathname === '/api/me/classes/join' && method === 'POST') {
      if (user.role !== 'student') return sendJson(res, 403, { error: 'Only student accounts can join classes. Teachers create classes in Admin -> Classes.' });
      const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
      const code = String(body.code || '').trim().toUpperCase();
      const cls = store.classes.find(c => c.code === code);
      if (!cls) return sendJson(res, 404, { error: 'No class found with that code. Check the code with your teacher.' });
      cls.studentIds = cls.studentIds || [];
      const already = cls.studentIds.includes(user.id);
      if (!already) { cls.studentIds.push(user.id); persist(); }
      return sendJson(res, 200, { already, class: serializeClass(cls) });
    }
    if (pathname === '/api/me/classes' && method === 'GET') {
      const mine = store.classes.filter(c => (c.studentIds || []).includes(user.id)).map(serializeClass);
      return sendJson(res, 200, { classes: mine, total: mine.length });
    }
    if (pathname === '/api/me/assignments' && method === 'GET') {
      const myClassIds = new Set(store.classes.filter(c => (c.studentIds || []).includes(user.id)).map(c => c.id));
      const list = store.assignments.filter(a => myClassIds.has(a.classId))
        .slice()
        .sort((x, y) => String(x.dueAt || '9999').localeCompare(String(y.dueAt || '9999')))
        .map(a => serializeAssignmentMine(a, user));
      return sendJson(res, 200, { assignments: list, total: list.length });
    }
    if (pathname === '/api/admin/classes' && method === 'POST') {
      const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
      const name = String(body.name || '').trim();
      if (name.length < 2 || name.length > 80) return sendJson(res, 400, { error: 'Class name must be 2-80 characters.' });
      const subjectId = String(body.subjectId || '');
      if (subjectId && !store.catalog.subjects[subjectId]) return sendJson(res, 400, { error: 'Unknown subject.' });
      const cls = {
        id: crypto.randomUUID(), name, code: makeClassCode(),
        subjectId: subjectId || null, teacherId: user.id, studentIds: [],
        createdAt: new Date().toISOString()
      };
      store.classes.push(cls);
      persist();
      return sendJson(res, 201, { class: serializeClass(cls) });
    }
    if (pathname === '/api/admin/classes' && method === 'GET') {
      const list = store.classes
        .filter(c => user.role === 'admin' || user.role === 'superadmin' || c.teacherId === user.id)
        .slice()
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .map(serializeClass);
      return sendJson(res, 200, { classes: list, total: list.length });
    }
    const clsAction = pathname.match(/^\/api\/admin\/classes\/([^/]+)(?:\/students(?:\/([^/]+))?)?$/);
    if (clsAction) {
      const cls = store.classes.find(c => c.id === decodeURIComponent(clsAction[1]));
      if (!cls) return sendJson(res, 404, { error: 'Class not found.' });
      if (!canManageClass(cls, user)) return sendJson(res, 403, { error: 'You do not manage this class.' });
      const isStudentsPath = pathname.endsWith('/students');
      if (method === 'PATCH' && !isStudentsPath && !clsAction[2]) {
        const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
        let touched = false;
        if (body.name !== undefined) {
          const name = String(body.name).trim();
          if (name.length < 2 || name.length > 80) return sendJson(res, 400, { error: 'Class name must be 2-80 characters.' });
          cls.name = name; touched = true;
        }
        if (body.subjectId !== undefined) {
          const sid = String(body.subjectId || '');
          if (sid && !store.catalog.subjects[sid]) return sendJson(res, 400, { error: 'Unknown subject.' });
          cls.subjectId = sid || null; touched = true;
        }
        if (!touched) return sendJson(res, 400, { error: 'Nothing to update.' });
        persist();
        return sendJson(res, 200, { class: serializeClass(cls) });
      }
      if (method === 'DELETE' && !isStudentsPath && !clsAction[2]) {
        store.assignments = store.assignments.filter(a => a.classId !== cls.id);
        store.announcements = (store.announcements || []).filter(a => a.classId !== cls.id);
        store.classes = store.classes.filter(c => c.id !== cls.id);
        persist();
        return sendJson(res, 200, { ok: true });
      }
      if (method === 'POST' && isStudentsPath && !clsAction[2]) {
        const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
        const stu = findUserByEmail(String(body.email || ''));
        if (!stu || stu.role !== 'student') return sendJson(res, 400, { error: 'No student account found with that email.' });
        cls.studentIds = cls.studentIds || [];
        if (!cls.studentIds.includes(stu.id)) cls.studentIds.push(stu.id);
        persist();
        return sendJson(res, 200, { class: serializeClass(cls) });
      }
      if (method === 'DELETE' && clsAction[2]) {
        const sid2 = decodeURIComponent(clsAction[2]);
        cls.studentIds = (cls.studentIds || []).filter(id => id !== sid2);
        persist();
        return sendJson(res, 200, { class: serializeClass(cls) });
      }
      return sendJson(res, 404, { error: 'Not found.' });
    }
    if (pathname === '/api/admin/assignments' && method === 'POST') {
      const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
      const cls = store.classes.find(c => c.id === String(body.classId || ''));
      if (!cls) return sendJson(res, 400, { error: 'Choose a class first.' });
      if (!canManageClass(cls, user)) return sendJson(res, 403, { error: 'You do not manage this class.' });
      const title = String(body.title || '').trim();
      if (title.length < 3 || title.length > 120) return sendJson(res, 400, { error: 'Assignment title must be 3-120 characters.' });
      const kind = ['lesson', 'practice', 'mock'].includes(body.kind) ? body.kind : 'lesson';
      const subjectId = String(body.subjectId || '');
      if (!store.catalog.subjects[subjectId]) return sendJson(res, 400, { error: 'Choose a subject.' });
      const topicId = String(body.topicId || '');
      if (kind !== 'mock' || topicId) {
        if (!topicId || !findTopic(subjectId, topicId)) return sendJson(res, 400, { error: 'Choose a lesson for this assignment.' });
      }
      let minutes = null;
      if (kind === 'mock') {
        const m = parseInt(body.minutes, 10);
        minutes = Number.isInteger(m) ? Math.max(1, Math.min(180, m)) : 20;
      }
      let dueAt = null;
      if (body.dueAt) {
        const dParsed = new Date(body.dueAt);
        if (Number.isNaN(dParsed.getTime())) return sendJson(res, 400, { error: 'Due date is not a valid date.' });
        dueAt = dParsed.toISOString();
      }
      const asg = {
        id: crypto.randomUUID(), classId: cls.id, teacherId: user.id, title, kind,
        subjectId, topicId: topicId || null, minutes, dueAt,
        instructions: String(body.instructions || '').slice(0, 1000),
        createdAt: new Date().toISOString()
      };
      store.assignments.push(asg);
      persist();
      return sendJson(res, 201, { assignment: serializeAssignmentAdmin(asg) });
    }
    if (pathname === '/api/admin/assignments' && method === 'GET') {
      const list = store.assignments
        .filter(a => user.role === 'admin' || a.teacherId === user.id)
        .slice()
        .sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt)))
        .map(serializeAssignmentAdmin);
      return sendJson(res, 200, { assignments: list, total: list.length });
    }
    const asgReport = pathname.match(/^\/api\/admin\/assignments\/([^/]+)\/report$/);
    if (asgReport && method === 'GET') {
      const asg = store.assignments.find(a => a.id === decodeURIComponent(asgReport[1]));
      if (!asg) return sendJson(res, 404, { error: 'Assignment not found.' });
      if (user.role !== 'admin' && asg.teacherId !== user.id) return sendJson(res, 403, { error: 'You do not manage this assignment.' });
      const cls = store.classes.find(c => c.id === asg.classId);
      const students = (cls ? (cls.studentIds || []).map(id => store.users.find(u => u.id === id)).filter(Boolean) : []).map(stu => {
        const s2 = assignmentStatusFor(stu, asg);
        return {
          id: stu.id, name: stu.name, email: stu.email, lastActiveAt: stu.lastActiveAt || null,
          done: s2.done, overdue: s2.overdue, progressPct: s2.progressPct, acc: s2.acc, score: s2.score
        };
      });
      return sendJson(res, 200, { assignment: serializeAssignmentAdmin(asg), students });
    }
    const asgAction = pathname.match(/^\/api\/admin\/assignments\/([^/]+)$/);
    if (asgAction && method === 'DELETE') {
      const asg = store.assignments.find(a => a.id === decodeURIComponent(asgAction[1]));
      if (!asg) return sendJson(res, 404, { error: 'Assignment not found.' });
      if (user.role !== 'admin' && asg.teacherId !== user.id) return sendJson(res, 403, { error: 'You do not manage this assignment.' });
      store.assignments = store.assignments.filter(a => a.id !== asg.id);
      persist();
      return sendJson(res, 200, { ok: true });
    }

    // --- AI course advice (student's selected course + university + progress) ---
    if (pathname === '/api/me/ai/course-advice' && method === 'POST') {
      if (aiRateLimited(user.id + ':courseai')) return sendJson(res, 429, { error: 'AI course advice is cooling down — try again in a minute.' });
      try { await readBody(req).catch(() => ({})); } catch (e) {}
      if (!user.courseId) return sendJson(res, 400, { error: 'Choose a course first (Courses tab or onboarding), then ask AI about it.' });
      let course = null, facultyName = '';
      for (const f of (store.catalog.faculties || [])) {
        const c = (f.courses || []).find(x => x.id === user.courseId);
        if (c) { course = c; facultyName = f.name; break; }
      }
      if (!course) return sendJson(res, 400, { error: 'Your saved course could not be found. Please choose your course again in Settings.' });
      const prog = user.progress || {};
      const currentIds = [];
      (course.subjects || []).forEach(sid => { if (store.catalog.subjects[sid] && !currentIds.includes(sid)) currentIds.push(sid); });
      (user.extraSubjects || []).forEach(sid => { if (store.catalog.subjects[sid] && !currentIds.includes(sid)) currentIds.push(sid); });
      const perSubject = [];
      const weak = [];
      let totDone = 0, totQ = 0, totCorr = 0, totAtt = 0;
      currentIds.forEach(sid => {
        const subj = store.catalog.subjects[sid];
        let sDone = 0, sTot = 0, sCorr = 0, sAtt = 0, topicsDone = 0;
        (subj.topics || []).filter(t => !t.status || t.status === 'published').forEach(t => {
          const tp = topicProgressFor(user, sid, t.id);
          sDone += tp.done; sTot += tp.total; sCorr += tp.corr; sAtt += tp.done;
          if (tp.completed) topicsDone++;
          if (tp.done >= 5) weak.push({ subject: subj.name, topic: t.name, pct: tp.pct, acc: tp.acc, done: tp.done, total: tp.total });
        });
        totDone += sDone; totQ += sTot; totCorr += sCorr; totAtt += sAtt;
        perSubject.push({
          subject: subj.name, progressPct: sTot ? Math.round(sDone / sTot * 100) : 0,
          acc: sAtt ? Math.round(sCorr / sAtt * 100) : null,
          answered: sDone, total: sTot, topicsCompleted: topicsDone, topicsTotal: (subj.topics || []).filter(t => !t.status || t.status === 'published').length
        });
      });
      weak.sort((a, b2) => ((a.acc == null ? 101 : a.acc) - (b2.acc == null ? 101 : b2.acc)) || (a.pct - b2.pct));
      const { university, entry } = universityCourseEntry(user.university || '', user.courseId);
      const nameToId = {};
      Object.keys(store.catalog.subjects || {}).forEach(sid => { nameToId[store.catalog.subjects[sid].name] = sid; });
      const utmeNames = entry && Array.isArray(entry.utmeSubjects) ? entry.utmeSubjects : [];
      const missingUtme = utmeNames.filter(nm => !currentIds.includes(nameToId[nm]));
      const ctx = {
        course: { faculty: facultyName, course: course.name },
        university: {
          name: user.university || null, shortName: university ? university.shortName : null, state: university ? university.state : null,
          entry: entry ? {
            universityCourseName: entry.universityCourseName || null, utmeSubjects: utmeNames,
            jambCutoff: entry.jambCutoff ? { score: entry.jambCutoff.score, year: entry.jambCutoff.year, confidence: entry.jambCutoff.confidence } : null,
            jupebMinPoints: entry.jupeb ? (entry.jupeb.minPoints ?? null) : null,
            jupebAccepted: entry.jupeb ? (entry.jupeb.accepted ?? null) : null
          } : null
        },
        currentSubjects: currentIds.map(sid => store.catalog.subjects[sid].name),
        missingUtmeSubjects: missingUtme,
        progress: {
          overallPct: totQ ? Math.round(totDone / totQ * 100) : 0,
          accuracyPct: totAtt ? Math.round(totCorr / totAtt * 100) : null,
          answered: totDone, totalQuestions: totQ,
          completedTopics: Object.keys(prog.completedTopics || {}).length,
          perSubject, weakTopics: weak.slice(0, 5)
        },
        examYear: user.examYear || null, goal: user.goal || null, dailyTarget: user.dailyTarget || null,
        accountCreatedAt: user.createdAt || null
      };
      try {
        const out = await groqCourseAdvice(ctx);
        return sendJson(res, 200, {
          advice: out.advice, model: out.model, missingUtmeSubjects: missingUtme, courseName: course.name,
          facts: {
            overallPct: ctx.progress.overallPct, accuracyPct: ctx.progress.accuracyPct,
            answered: ctx.progress.answered, totalQuestions: ctx.progress.totalQuestions
          }
        });
      } catch (err) {
        return sendJson(res, err.status || 502, { error: err.message || 'AI course advice failed.' });
      }
    }

    // --- Class announcements (broadcast to students' notifications) ---
    const annPost = pathname.match(/^\/api\/admin\/classes\/([^/]+)\/announce$/);
    if (annPost && method === 'POST') {
      const cls = store.classes.find(c => c.id === decodeURIComponent(annPost[1]));
      if (!cls) return sendJson(res, 404, { error: 'Class not found.' });
      if (!canManageClass(cls, user)) return sendJson(res, 403, { error: 'You do not manage this class.' });
      const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
      const title = String(body.title || '').trim();
      if (title.length < 3 || title.length > 120) return sendJson(res, 400, { error: 'Announcement title must be 3-120 characters.' });
      const bodyText = String(body.body || '').trim();
      if (bodyText.length < 1 || bodyText.length > 500) return sendJson(res, 400, { error: 'Announcement message must be 1-500 characters.' });
      const trimmedBody = bodyText.slice(0, 500);
      let recipients = 0;
      (cls.studentIds || []).forEach(id => {
        const stu = store.users.find(u => u.id === id);
        if (!stu) return;
        pushNotification(stu, { type: 'announcement', title: 'Announcement: ' + title, body: trimmedBody, classId: cls.id });
        recipients++;
      });
      const record = {
        id: crypto.randomUUID(), classId: cls.id, teacherId: user.id, title, body: trimmedBody,
        recipients, createdAt: new Date().toISOString()
      };
      store.announcements = store.announcements || [];
      store.announcements.push(record);
      persist();
      return sendJson(res, 201, { ok: true, recipients, announcement: record });
    }
    const annList = pathname.match(/^\/api\/admin\/classes\/([^/]+)\/announcements$/);
    if (annList && method === 'GET') {
      const cls = store.classes.find(c => c.id === decodeURIComponent(annList[1]));
      if (!cls) return sendJson(res, 404, { error: 'Class not found.' });
      if (!canManageClass(cls, user)) return sendJson(res, 403, { error: 'You do not manage this class.' });
      const list = (store.announcements || [])
        .filter(a => a.classId === cls.id)
        .slice()
        .sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt)));
      return sendJson(res, 200, { announcements: list, total: list.length });
    }

    // Admin question bank
    if (pathname === '/api/admin/questions' && method === 'GET') {
      const out = [];
      Object.keys(store.catalog.subjects || {}).forEach(sid => {
        const s = store.catalog.subjects[sid];
        (s.topics || []).forEach(t => {
          (t.questions || []).forEach((q, i) => out.push({
            id: q.id, subjectId: sid, topicId: t.id, index: i, status: q.status || 'published',
            q: q.q, options: q.options || [], answer: q.answer, explanation: q.explanation || '',
            yearTag: q.yearTag || '', difficulty: q.difficulty || '', source: q.source || '',
            createdBy: q.createdBy || null, createdAt: q.createdAt || null,
            flagReason: q.flagReason || '', flaggedAt: q.flaggedAt || null
          }));
        });
      });
      return sendJson(res, 200, { questions: out, total: out.length });
    }
    if (pathname === '/api/admin/questions' && method === 'POST') {
      const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
      const subject = store.catalog.subjects[body.subjectId];
      const topic = subject && (subject.topics || []).find(t => t.id === body.topicId);
      if (!topic) return sendJson(res, 400, { error: 'Unknown subject or topic.' });
      if (!body.q || !Array.isArray(body.options) || body.options.length < 2 || !Number.isInteger(body.answer) || body.answer < 0 || body.answer >= body.options.length) {
        return sendJson(res, 400, { error: 'A question needs a stem, at least 2 options and a valid answer index.' });
      }
      const q = {
        id: 'q_' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
        q: String(body.q), options: body.options.map(String),
        answer: body.answer, explanation: String(body.explanation || ''),
        yearTag: String(body.yearTag || ''), difficulty: String(body.difficulty || ''),
        source: String(body.source || 'admin'), status: body.status === 'published' ? 'published' : 'draft',
        createdBy: user.id, createdAt: new Date().toISOString()
      };
      topic.questions = topic.questions || [];
      topic.questions.push(q);
      persist();
      return sendJson(res, 201, { question: q });
    }
    if (pathname === '/api/me/transcribe' && method === 'POST') {
      const bT = await readBody(req, 10 * 1024 * 1024).catch(e => { throw Object.assign(e, { status: 400 }); });
      const aud = bT && bT.audio;
      const mm = aud && String(aud.dataUrl || '').match(/^data:([^;,]+);base64,(.+)$/s);
      if (!mm) return sendJson(res, 400, { error: 'No audio received.' });
      const audioBuf = Buffer.from(mm[2], 'base64');
      if (!audioBuf.length || audioBuf.length > 8 * 1024 * 1024) return sendJson(res, 400, { error: 'Audio must be between 1 byte and 8 MB.' });
      const keyT = groqApiKey();
      if (!keyT) return sendJson(res, 503, { error: 'Voice input is not configured.' });
      const extT = mm[1].includes('webm') ? 'webm' : (mm[1].includes('mp4') || mm[1].includes('m4a') ? 'm4a' : (mm[1].includes('wav') ? 'wav' : 'mp3'));
      const form = new FormData();
      form.append('file', new Blob([audioBuf], { type: mm[1] }), 'voice.' + extT);
      form.append('model', 'whisper-large-v3-turbo');
      const rT = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: 'Bearer ' + keyT }, body: form }).catch(() => null);
      if (!rT || !rT.ok) return sendJson(res, 502, { error: 'Could not hear that clearly — please try again.' });
      const jT = await rT.json().catch(() => ({}));
      return sendJson(res, 200, { text: String(jT.text || '').trim() });
    }
    if (pathname === '/api/me/speak' && method === 'POST') {
      const bS = await readBody(req, 1024 * 1024).catch(e => { throw Object.assign(e, { status: 400 }); });
      const textS = String((bS && bS.text) || '').trim().slice(0, 800);
      if (!textS) return sendJson(res, 400, { error: 'Nothing to speak.' });
      const keyS = groqApiKey();
      if (!keyS) return sendJson(res, 503, { error: 'Voice is not configured.' });
      const rS = await fetch('https://api.groq.com/openai/v1/audio/speech', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + keyS },
        body: JSON.stringify({ model: 'canopylabs/orpheus-v1-english', voice: 'tara', input: textS, response_format: 'mp3' })
      }).catch(() => null);
      if (!rS || !rS.ok) return sendJson(res, 502, { error: 'Voice playback is unavailable right now.' });
      const dataS = Buffer.from(await rS.arrayBuffer());
      return sendJson(res, 200, { audio: 'data:audio/mpeg;base64,' + dataS.toString('base64') });
    }
    if (pathname === '/api/me/ai-models' && method === 'GET') {
      return sendJson(res, 200, { current: AI_MODELS.tutor, models: TUTOR_MODELS });
    }
    if (pathname === '/api/admin/ai/status' && method === 'GET') {
      return sendJson(res, 200, { configured: !!groqApiKey(), model: GROQ_MODEL, models: AI_MODELS });
    }
    if (pathname === '/api/admin/ai/refine' && method === 'POST') {
      if (aiRateLimited(user.id)) return sendJson(res, 429, { error: 'AI refine is cooling down — try again in a minute.' });
      const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
      const options = Array.isArray(body.options) ? body.options.map(o => String(o).trim()).slice(0, 4) : [];
      const qText = String(body.q || '').trim();
      if (qText.length < 10) return sendJson(res, 400, { error: 'Type the question first (at least a short sentence), then ask AI to refine it.' });
      if (options.length < 2 || options.some(o => !o)) return sendJson(res, 400, { error: 'Fill in the options before AI refine — AI needs something to check.' });
      while (options.length < 4) options.push('');
      const ans = Number.isInteger(body.answer) && body.answer >= 0 && body.answer < 4 ? body.answer : null;
      try {
        const suggestion = await groqRefineQuestion({
          subjectId: String(body.subjectId || ''), topicId: String(body.topicId || ''),
          difficulty: String(body.difficulty || ''), q: qText, options,
          answer: ans, explanation: String(body.explanation || '')
        });
        return sendJson(res, 200, { suggestion });
      } catch (err) {
        return sendJson(res, err.status || 502, { error: err.message || 'AI refine failed.' });
      }
    }
    if (pathname === '/api/admin/ai/generate-questions' && method === 'POST') {
      if (aiRateLimited(user.id + ':genq')) return sendJson(res, 429, { error: 'AI question-setting is cooling down — try again in a minute.' });
      const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
      const subjectId = String(body.subjectId || '');
      const topicId = String(body.topicId || '');
      const found = findTopic(subjectId, topicId);
      if (!found) return sendJson(res, 400, { error: 'Choose a lesson first — AI sets questions from its lesson material.' });
      let count = parseInt(body.count, 10);
      if (!Number.isFinite(count)) count = 5;
      count = Math.max(1, Math.min(10, count));
      const difficulty = ['Easy', 'Medium', 'Hard', 'Mixed'].includes(body.difficulty) ? body.difficulty : 'Medium';
      try {
        const gen = await groqGenerateQuestions({
          subjectName: found.subject.name, topicName: found.topic.name,
          lesson: String(found.topic.lesson || ''), count, difficulty,
          existingStems: (found.topic.questions || []).slice(0, 8).map(q => q.q)
        });
        return sendJson(res, 200, { questions: gen.questions, dropped: gen.dropped, model: gen.model, requested: count });
      } catch (err) {
        return sendJson(res, err.status || 502, { error: err.message || 'AI question generation failed.' });
      }
    }
    if (pathname === '/api/admin/ai/refine-lesson' && method === 'POST') {
      if (aiRateLimited(user.id + ':lesrefine')) return sendJson(res, 429, { error: 'AI lesson editing is cooling down — try again in a minute.' });
      const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
      const found = findTopic(String(body.subjectId || ''), String(body.topicId || ''));
      if (!found) return sendJson(res, 400, { error: 'Choose a lesson first.' });
      const lessonText = String(body.lesson || '').trim();
      if (lessonText.length < 80) return sendJson(res, 400, { error: 'Write or paste the lesson text first (at least a short paragraph), then ask AI to refine it.' });
      const exercises = Array.isArray(body.exercises)
        ? body.exercises.slice(0, 40).map(ex => ({ prompt: String((ex && (ex.prompt || ex.q)) || '').trim().slice(0, 600), answer: String((ex && ex.answer) || '').trim().slice(0, 600) })).filter(ex => ex.prompt && ex.answer)
        : [];
      try {
        const suggestion = await groqRefineLesson({
          subjectName: found.subject.name, topicName: found.topic.name,
          name: String(body.name || found.topic.name), lesson: lessonText,
          minutes: Number.isInteger(body.minutes) ? body.minutes : null, exercises
        });
        return sendJson(res, 200, { suggestion });
      } catch (err) {
        return sendJson(res, err.status || 502, { error: err.message || 'AI lesson refine failed.' });
      }
    }
    if (pathname === '/api/admin/reports' && method === 'GET') {
      let wantStatus = 'all';
      try { wantStatus = new URL(req.url, 'http://x').searchParams.get('status') || 'all'; } catch (e) {}
      const list = store.reports
        .filter(r => wantStatus === 'all' || r.status === wantStatus)
        .slice()
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .map(r => {
          const found = resolveQuestion(r.questionId);
          const reporter = store.users.find(u => u.id === r.reporterId);
          return Object.assign({}, r, {
            question: found ? { q: found.question.q, options: found.question.options || [], answer: found.question.answer, status: found.question.status || 'published' } : null,
            reporterEmail: reporter ? reporter.email : null
          });
        });
      return sendJson(res, 200, { reports: list, total: list.length, pending: store.reports.filter(r => r.status === 'pending').length });
    }
    const reportMatch = pathname.match(/^\/api\/admin\/reports\/(.+)$/);
    if (reportMatch && method === 'PATCH') {
      const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
      if (!['reviewed', 'dismissed'].includes(body.status)) {
        return sendJson(res, 400, { error: 'Status must be reviewed or dismissed.' });
      }
      const report = store.reports.find(r => r.id === decodeURIComponent(reportMatch[1]));
      if (!report) return sendJson(res, 404, { error: 'Report not found.' });
      report.status = body.status;
      report.adminNote = String(body.adminNote || '').slice(0, 500);
      report.reviewedAt = new Date().toISOString();
      report.reviewedBy = user.id;
      const reporter = store.users.find(u => u.id === report.reporterId);
      const subjName = (store.catalog.subjects[report.subjectId] || {}).name || report.subjectId;
      pushNotification(reporter, {
        type: body.status === 'reviewed' ? 'report_reviewed' : 'report_dismissed',
        title: body.status === 'reviewed' ? 'Your report was reviewed' : 'Your report was dismissed',
        body: ('Thanks for reporting a question in ' + subjName + '. ' + (report.adminNote ? 'Reviewer note: ' + report.adminNote : (body.status === 'reviewed' ? 'Our team reviewed it and took action.' : 'Our team looked into it and kept the question as it is.'))),
        reportId: report.id
      });
      persist();
      return sendJson(res, 200, { report });
    }
    // --- Teacher upgrade requests (superadmin decides) + suggestions (staff reads) ---
    if (pathname === '/api/admin/upgrade-requests' && method === 'GET') {
      if (user.role !== 'superadmin') return sendJson(res, 403, { error: 'Only the super admin can view teacher upgrade requests.' });
      let wantStatus = 'all';
      try { wantStatus = new URL(req.url, 'http://x').searchParams.get('status') || 'all'; } catch (e) {}
      const list = (store.upgradeRequests || [])
        .filter(r => wantStatus === 'all' || r.status === wantStatus)
        .slice()
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      return sendJson(res, 200, { requests: list, total: list.length, pending: (store.upgradeRequests || []).filter(r => r.status === 'pending').length });
    }
    const upgradeReqMatch = pathname.match(/^\/api\/admin\/upgrade-requests\/([^/]+)$/);
    if (upgradeReqMatch && method === 'PATCH') {
      const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
      if (user.role !== 'superadmin') return sendJson(res, 403, { error: 'Only the super admin can decide teacher upgrade requests.' });
      if (!['approved', 'denied'].includes(body.status)) {
        return sendJson(res, 400, { error: 'Status must be approved or denied.' });
      }
      const rec = (store.upgradeRequests || []).find(r => r.id === decodeURIComponent(upgradeReqMatch[1]));
      if (!rec) return sendJson(res, 404, { error: 'Upgrade request not found.' });
      if (rec.status !== 'pending') return sendJson(res, 409, { error: 'This upgrade request has already been decided.' });
      rec.status = body.status;
      rec.decidedAt = new Date().toISOString();
      rec.decidedBy = user.id;
      const target = store.users.find(u => u.id === rec.userId);
      if (target) {
        if (body.status === 'approved') {
          target.role = 'teacher';
          pushNotification(target, { type: 'account_upgraded', title: 'You are now a Teacher', body: 'Your upgrade request was approved. You are now a Teacher on SciencePrep.', requestId: rec.id });
        } else {
          pushNotification(target, { type: 'upgrade_request_denied', title: 'Teacher request update', body: 'Your teacher upgrade request was not approved this time. You can keep learning as a student and request again later.', requestId: rec.id });
        }
      }
      persist();
      return sendJson(res, 200, { request: rec });
    }
    if (pathname === '/api/admin/suggestions' && method === 'GET') {
      if (!isStaff(user)) return sendJson(res, 403, { error: 'Admin or teacher access required.' });
      const list = (store.suggestions || [])
        .slice()
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      return sendJson(res, 200, { suggestions: list, total: list.length });
    }
    if (pathname === '/api/admin/stats' && method === 'GET') {
      const bySubject = {};
      let published = 0, draft = 0, flagged = 0, totalQ = 0;
      Object.keys(store.catalog.subjects || {}).forEach(sid => {
        bySubject[sid] = { published: 0, draft: 0, flagged: 0, total: 0 };
        ((store.catalog.subjects[sid] || {}).topics || []).forEach(t => (t.questions || []).forEach(q => {
          const st = q.status || 'published';
          bySubject[sid].total++; totalQ++;
          if (st === 'published') { bySubject[sid].published++; published++; }
          else if (st === 'flagged') { bySubject[sid].flagged++; flagged++; }
          else { bySubject[sid].draft++; draft++; }
        }));
      });
      const roleCounts = { student: 0, teacher: 0, admin: 0, superadmin: 0 };
      let attempts = 0;
      const activityByDay = [];
      for (let d = 6; d >= 0; d--) {
        const dt = new Date(); dt.setDate(dt.getDate() - d);
        const key = dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
        activityByDay.push({ date: key, count: 0 });
      }
      const dayIndex = {};
      activityByDay.forEach((d, i) => { dayIndex[d.date] = i; });
      const recentQ = [];
      Object.keys(store.catalog.subjects || {}).forEach(sid => {
        ((store.catalog.subjects[sid] || {}).topics || []).forEach(t => (t.questions || []).forEach(q => {
          if (q.createdAt) recentQ.push({ id: q.id, q: q.q, subjectId: sid, topicId: t.id, status: q.status || 'published', createdAt: q.createdAt });
        }));
      });
      recentQ.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      store.users.forEach(u => {
        if (roleCounts[u.role] !== undefined) roleCounts[u.role]++; else roleCounts.student++;
        const p = u.progress || {};
        attempts += p.attempts || 0;
        if (p.activity) Object.keys(p.activity).forEach(k => {
          if (k in dayIndex) activityByDay[dayIndex[k]].count += (p.activity[k] || 0);
        });
      });
      const recentUsers = store.users.slice()
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        .slice(0, 5)
        .map(u => ({ name: u.name, email: u.email, role: u.role, courseId: u.courseId || null, createdAt: u.createdAt || null }));
      return sendJson(res, 200, {
        users: { total: store.users.length, students: roleCounts.student, teachers: roleCounts.teacher, admins: roleCounts.admin, superadmins: roleCounts.superadmin },
        questions: { total: totalQ, published, draft, flagged, bySubject },
        attempts, activityByDay,
        recentQuestions: recentQ.slice(0, 5), recentUsers
      });
    }
    if (pathname === '/api/admin/users' && method === 'GET') {
      const list = store.users.map(u => {
        const p = u.progress || {};
        const att = p.attempts || 0;
        return Object.assign(publicUser(u), {
          createdAt: u.createdAt || null, attempts: att, correct: p.correct || 0,
          accuracy: att ? Math.round((p.correct || 0) / att * 100) : null,
          answered: Object.keys(p.answered || {}).length
        });
      }).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
      return sendJson(res, 200, { users: list, total: list.length });
    }
    const userMatch = pathname.match(/^\/api\/admin\/users\/(.+)$/);
    if (userMatch && method === 'PATCH') {
      const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
      if (user.role !== 'superadmin') {
        return sendJson(res, 403, { error: 'Only the super admin can change account roles.' });
      }
      if (!['student', 'teacher', 'admin', 'superadmin'].includes(body.role)) {
        return sendJson(res, 400, { error: 'Role must be student, teacher, admin or superadmin.' });
      }
      const target = store.users.find(u => u.id === decodeURIComponent(userMatch[1]));
      if (!target) return sendJson(res, 404, { error: 'User not found.' });
      if (target.id === user.id) {
        return sendJson(res, 400, { error: 'You cannot change your own role.' });
      }
      const oldRole = target.role;
      const upgraded = (ROLE_RANK[body.role] || 0) > (ROLE_RANK[oldRole] || 0);
      target.role = body.role;
      pushNotification(target, upgraded ? {
        type: 'account_upgraded', title: 'Your account was upgraded',
        body: 'You have been upgraded to ' + body.role + ' by the SciencePrep team.'
      } : {
        type: 'account_changed', title: 'Your account role changed',
        body: 'Your account role has been changed to ' + body.role + ' by the SciencePrep team.'
      });
      persist();
      return sendJson(res, 200, { user: publicUser(target) });
    }
    if (userMatch && method === 'DELETE') {
      if (user.role !== 'superadmin') {
        return sendJson(res, 403, { error: 'Only the super admin can delete accounts.' });
      }
      const target = store.users.find(u => u.id === decodeURIComponent(userMatch[1]));
      if (!target) return sendJson(res, 404, { error: 'User not found.' });
      if (target.id === user.id) {
        return sendJson(res, 400, { error: 'You cannot delete your own account.' });
      }
      if (target.role === 'superadmin') {
        return sendJson(res, 403, { error: 'Super admin accounts cannot be deleted by another super admin.' });
      }
      store.users = store.users.filter(u => u.id !== target.id);
      (store.classes || []).forEach(c => { c.studentIds = (c.studentIds || []).filter(id => id !== target.id); });
      persist();
      return sendJson(res, 200, { ok: true });
    }
    const patchMatch = pathname.match(/^\/api\/admin\/questions\/(.+)$/);
    if (patchMatch && method === 'DELETE') {
      const id = decodeURIComponent(patchMatch[1]);
      let removed = false;
      Object.values(store.catalog.subjects || {}).forEach(s => (s.topics || []).forEach(t => {
        const idx = (t.questions || []).findIndex(q => q.id === id);
        if (idx > -1) { t.questions.splice(idx, 1); removed = true; }
      }));
      if (!removed) return sendJson(res, 404, { error: 'Question not found.' });
      persist();
      return sendJson(res, 200, { ok: true });
    }
    if (patchMatch && method === 'PATCH') {
      const id = decodeURIComponent(patchMatch[1]);
      const body = await readBody(req).catch(e => { throw Object.assign(e, { status: 400 }); });
      let foundQ = null;
      Object.values(store.catalog.subjects || {}).forEach(s => (s.topics || []).forEach(t => (t.questions || []).forEach(q => { if (q.id === id) foundQ = q; })));
      if (!foundQ) return sendJson(res, 404, { error: 'Question not found.' });
      if (body.status !== undefined) {
        if (!['draft', 'published', 'flagged'].includes(body.status)) {
          return sendJson(res, 400, { error: 'Status must be draft, published or flagged.' });
        }
        foundQ.status = body.status;
        if (body.status === 'flagged') {
          foundQ.flagReason = String(body.flagReason || 'Flagged for review').slice(0, 500);
          foundQ.flaggedAt = new Date().toISOString();
          foundQ.flaggedBy = user.id;
        } else {
          delete foundQ.flagReason; delete foundQ.flaggedAt; delete foundQ.flaggedBy;
        }
      }
      if (body.answer !== undefined) {
        const optsLen = (foundQ.options || []).length;
        if (!Number.isInteger(body.answer) || body.answer < 0 || body.answer >= optsLen) {
          return sendJson(res, 400, { error: 'Answer must be an option index.' });
        }
        foundQ.answer = body.answer;
      }
      if (body.options !== undefined) {
        if (!Array.isArray(body.options) || body.options.length !== 4 || body.options.some(o => !String(o).trim())) {
          return sendJson(res, 400, { error: 'Options must be 4 non-empty strings.' });
        }
        foundQ.options = body.options.map(String);
        if (foundQ.answer >= 4) foundQ.answer = 0;
      }
      if (body.explanation !== undefined) foundQ.explanation = String(body.explanation).slice(0, 2000);
      persist();
      return sendJson(res, 200, { question: foundQ });
    }
    return sendJson(res, 404, { error: 'Not found.' });
  }

  return sendJson(res, 404, { error: 'Not found.' });
}

// --- static frontend ---
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.json': 'application/json',
  '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8'
};
const GZIP_EXT = new Set(['.html', '.css', '.js', '.svg', '.ttf', '.woff2', '.json', '.txt']);
function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel.startsWith('/uploads/')) {
    const upName = path.basename(rel);
    const upFile = path.join(__dirname, 'data', 'uploads', upName);
    if (upName !== rel.slice('/uploads/'.length) || !fs.existsSync(upFile)) { res.writeHead(404); return res.end('Not found'); }
    const upType = MIME[path.extname(upFile).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': upType, 'Cache-Control': 'public, max-age=86400' });
    if (req.method === 'HEAD') return res.end();
    return fs.createReadStream(upFile).pipe(res);
  }
  if (rel === '/') rel = '/index.html';
  let filePath = path.resolve(ROOT, '.' + rel);
  if (!filePath.startsWith(ROOT)) { res.writeHead(403); return res.end('Forbidden'); }
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    if (!path.extname(rel)) filePath = path.join(ROOT, 'index.html');
    else { res.writeHead(404); return res.end('Not found'); }
  }
  const ext = path.extname(filePath).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const cache = ext === '.html' ? 'no-cache, must-revalidate'
    : (ext === '.ttf' || ext === '.woff2' || ext === '.svg') ? 'public, max-age=86400'
    : 'public, max-age=300';
  const acceptGzip = (req.headers['accept-encoding'] || '').includes('gzip');
  if (req.method === 'GET' && acceptGzip && GZIP_EXT.has(ext)) {
    try {
      const raw = fs.readFileSync(filePath);
      if (raw.length > 1024) {
        const body = zlib.gzipSync(raw, { level: 6 });
        res.writeHead(200, {
          'Content-Type': type, 'Content-Length': body.length,
          'Content-Encoding': 'gzip', 'Vary': 'Accept-Encoding',
          'Cache-Control': cache, 'Last-Modified': fs.statSync(filePath).mtime.toUTCString()
        });
        return res.end(body);
      }
    } catch (e) { /* fall through */ }
  }
  const size = fs.statSync(filePath).size;
  const range = req.headers.range;
  const rm = range && range.match(/^bytes=(\d*)-(\d*)$/);
  if (rm && size > 0) {
    let start = rm[1] === '' ? 0 : parseInt(rm[1], 10);
    let end = rm[2] === '' ? size - 1 : parseInt(rm[2], 10);
    if (rm[1] === '' && rm[2] !== '') { start = Math.max(0, size - parseInt(rm[2], 10)); end = size - 1; }
    if (Number.isFinite(start) && Number.isFinite(end) && start <= end && start < size) {
      end = Math.min(end, size - 1);
      const stream = fs.createReadStream(filePath, { start, end });
      res.writeHead(206, {
        'Content-Type': type, 'Cache-Control': cache,
        'Content-Range': 'bytes ' + start + '-' + end + '/' + size,
        'Accept-Ranges': 'bytes', 'Content-Length': String(end - start + 1),
        'Last-Modified': fs.statSync(filePath).mtime.toUTCString()
      });
      if (req.method === 'HEAD') { stream.close(); return res.end(); }
      return stream.pipe(res);
    }
  }
  const stream = fs.createReadStream(filePath);
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': cache, 'Accept-Ranges': 'bytes', 'Content-Length': String(size), 'Last-Modified': fs.statSync(filePath).mtime.toUTCString() });
  if (req.method === 'HEAD') { stream.close(); return res.end(); }
  stream.pipe(res);
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  let pathname;
  try { pathname = new URL(req.url, 'http://x').pathname; } catch (e) { pathname = '/'; }
  try {
    if (pathname.startsWith('/api/')) await handleApi(req, res, pathname);
    else serveStatic(req, res, pathname);
  } catch (e) {
    const status = e.status || 500;
    if (!res.headersSent) sendJson(res, status, { error: status === 500 ? 'Server error.' : e.message });
    else res.end();
    if (status === 500) console.error('[scienceprep]', e.stack || e.message);
  }
});
server.listen(PORT, HOST, () => {
  console.log('[scienceprep] listening on http://' + HOST + ':' + PORT + ' (static root: ' + ROOT + ')');
});
process.on('SIGTERM', () => { flush(); process.exit(0); });
process.on('SIGINT', () => { flush(); process.exit(0); });
