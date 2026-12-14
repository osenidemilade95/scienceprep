(function () {
  'use strict';
  var DATA = window.SCIENCE_PREP;
  var LS_USER = 'scienceprep_user_v1';
  var LS_PROG = 'scienceprep_progress_v1';
  var LS_TOUR = 'scienceprep_tour_seen_v1';
  var FILM_LEN = 240; // seconds, lesson-film timeline the player engine drives

  function $(s, r) { return (r || document).querySelector(s); }
  function $all(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(x) {
    return String(x == null ? '' : x).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function loadJSON(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function saveJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function reducedMotion() {
    try { if (localStorage.getItem('scienceprep_motion_v1') === 'reduce') return true; } catch (e) {}
    return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec));
    var m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function todayKey(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }

  var user = loadJSON(LS_USER, null);
  var progress = loadJSON(LS_PROG, { answered: {}, attempts: 0, correct: 0, completedTopics: {}, video: {}, activity: {}, work: {} });
  progress.video = progress.video || {}; progress.activity = progress.activity || {}; progress.work = progress.work || {};
  var LS_TOKEN = 'scienceprep_token_v1';
  var LS_ADVERT = 'scienceprep_seen_advert_v1';
  var LS_STUDENT_MODE = 'scienceprep_view_student_v1';
  var LS_INSTALL_DISMISSED = 'scienceprep_install_dismissed_until';
  const APK_URL = '/assets/app/SciencePrep-latest.apk';
  function studentModeOn() { try { return localStorage.getItem(LS_STUDENT_MODE) === '1'; } catch (e) { return false; } }
  function setStudentMode(on) { try { if (on) localStorage.setItem(LS_STUDENT_MODE, '1'); else localStorage.removeItem(LS_STUDENT_MODE); } catch (e) {} }
  function isStaffUser() { return !!(user && (user.role === 'teacher' || user.role === 'admin' || user.role === 'superadmin')); }
  function seenAdvert() { return !!loadJSON(LS_ADVERT, false); }
  function markSeenAdvert() { saveJSON(LS_ADVERT, true); }
  var apiMode = false;
  var VIDEO_MANIFEST = {};
  var LIVE_MANIFEST = {};
  var PIC_MANIFEST = {};
  var syncTimer = null;
  var presenceTimer = null;
  function startPresenceHeartbeat() {
    if (presenceTimer || !user || !apiMode || !apiToken()) return;
    if (!isStaffUser()) return;
    var beat = function () {
      if (user && isStaffUser() && apiToken()) {
        apiFetch('/api/me/presence', { method: 'POST', body: {} }).catch(function () {});
      }
    };
    beat();
    presenceTimer = setInterval(beat, 30000);
  }
  function apiFetchBlob(path, timeout) {
    var headers = {};
    var tok = apiToken();
    if (tok) headers.Authorization = 'Bearer ' + tok;
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var tm = ctrl ? setTimeout(function () { ctrl.abort(); }, timeout || 30000) : null;
    var p = fetch(path, { headers: headers, signal: ctrl ? ctrl.signal : undefined }).then(function (r) {
      if (!r.ok) throw new Error('Could not load file (' + r.status + ')');
      return r.blob();
    });
    p.then(function () { clearTimeout(tm); }, function () { clearTimeout(tm); });
    return p;
  }
  function apiToken() { try { return localStorage.getItem(LS_TOKEN); } catch (e) { return null; } }
  function setApiToken(t) { try { if (t) localStorage.setItem(LS_TOKEN, t); else localStorage.removeItem(LS_TOKEN); } catch (e) {} }
  function apiFetch(path, opts) {
    opts = opts || {};
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var tm = ctrl ? setTimeout(function () { ctrl.abort(); }, opts.timeout || 8000) : null;
    var headers = { 'Content-Type': 'application/json' };
    var tok = apiToken();
    if (tok) headers.Authorization = 'Bearer ' + tok;
    var p = fetch(path, {
      method: opts.method || 'GET', headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: ctrl ? ctrl.signal : undefined
    }).then(async function (r) {
      var data = {};
      try { data = await r.json(); } catch (e) {}
      if (!r.ok) { var err = new Error(data.error || ('Request failed (' + r.status + ')')); err.status = r.status; err.data = data; if (data.eligibleAt) err.eligibleAt = data.eligibleAt; throw err; }
      return data;
    });
    p.then(function () { clearTimeout(tm); }, function () { clearTimeout(tm); });
    return p;
  }
  function scheduleSync() {
    if (!apiMode || !apiToken()) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(function () {
      apiFetch('/api/me/progress', { method: 'PUT', body: { progress: progress } }).catch(function () {});
    }, 700);
  }
  function saveProgress() { saveJSON(LS_PROG, progress); scheduleSync(); }
  function profileSync(data) {
    if (!apiMode || !apiToken()) return;
    apiFetch('/api/me/profile', { method: 'PUT', body: data }).then(function (r) {
      if (r && r.user) { user = r.user; saveJSON(LS_USER, user); }
    }).catch(function () {});
  }
  async function pullProgress() {
    try {
      var r = await apiFetch('/api/me/progress');
      var sp = r && r.progress;
      var has = sp && (sp.attempts > 0 || Object.keys(sp.answered || {}).length > 0);
      if (has) {
        progress = Object.assign({ answered: {}, attempts: 0, correct: 0, completedTopics: {}, video: {}, activity: {}, work: {} }, sp);
        saveJSON(LS_PROG, progress);
      } else if (progress.attempts > 0) {
        await apiFetch('/api/me/progress', { method: 'PUT', body: { progress: progress } }).catch(function () {});
      }
    } catch (e) { /* keep local progress */ }
  }
  async function restoreSession() {
    if (!apiToken()) return;
    try {
      var me = await apiFetch('/api/me');
      if (me && me.user) {
        user = me.user; saveJSON(LS_USER, user);
        if (user.theme) applyTheme(user.theme, false);
      }
    } catch (e) { setApiToken(null); return; }
    await pullProgress();
  }
  function renderNotifPanel(items) {
    var panel = $('#notifPanel');
    if (!panel) return;
    if (!items.length) {
      panel.innerHTML = '<p class="muted small" style="margin:4px">No notifications yet.</p>';
      return;
    }
    panel.innerHTML = items.slice(0, 20).map(function (n) {
      var when = '';
      try { when = new Date(n.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); } catch (e) {}
      return '<div class="notif-item"><strong>' + esc(n.title) + '</strong>' + (n.read ? '' : ' <span class="unread-dot" aria-label="Unread"></span>') +
        '<p class="small muted" style="margin:4px 0 0">' + esc(n.body || '') + '</p><p class="small muted" style="margin:2px 0 0">' + when + '</p></div>';
    }).join('');
  }
  function refreshNotifications(openPanel) {
    if (!user || !apiMode || !apiToken()) {
      var b0 = $('#bellBadge');
      if (b0) b0.hidden = true;
      return;
    }
    apiFetch('/api/me/notifications').then(function (r) {
      var items = r.notifications || [];
      var b = $('#bellBadge');
      if (b) { var u = r.unread || 0; b.hidden = u === 0; b.textContent = u > 99 ? '99+' : String(u); }
      if (openPanel) renderNotifPanel(items);
    }).catch(function () {});
  }
  function renderAuthArea() {
    startPresenceHeartbeat();
    var el = $('#authArea'); if (!el) return;
    if (user) {
      var avatarImg = user.avatar ? '<img class="auth-avatar" src="' + esc(user.avatar) + '" alt="">' : '';
      el.innerHTML = '<a class="tag tag-link" href="#/settings" aria-label="Open settings">' + avatarImg + esc((user.name || 'Student').split(' ')[0]) + '</a>' +
        ((studentModeOn() && isStaffUser()) ? '<a class="stu-chip" href="#/settings">Student mode</a>' : '') +
        '<a class="btn btn-quiet btn-sm" href="#/settings">Settings</a>' +
        ((user.role === 'admin' || user.role === 'teacher' || user.role === 'superadmin') ? '<a class="btn btn-quiet btn-sm" href="#/admin">Admin</a>' : '') +
        '<span class="bell-wrap"><button type="button" class="bell-btn" id="bellBtn" aria-label="Notifications" aria-haspopup="true">' + ICON.bell + '<span class="bell-badge" id="bellBadge" hidden></span></button><span id="notifPanel" class="notif-panel" hidden></span></span>' +
        '<button type="button" class="btn btn-quiet btn-sm" id="logoutBtn">Log out</button>';
      var bellBtn = $('#bellBtn');
      if (bellBtn) bellBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        var panel = $('#notifPanel');
        if (!panel) return;
        var willOpen = panel.hidden;
        panel.hidden = !willOpen;
        if (willOpen) {
          refreshNotifications(true);
          if (apiMode && apiToken()) {
            apiFetch('/api/me/notifications/read', { method: 'POST', body: { all: true } }).then(function (r) {
              var b = $('#bellBadge');
              if (b) { b.hidden = !(r.unread > 0); b.textContent = r.unread > 99 ? '99+' : String(r.unread || ''); }
            }).catch(function () {});
          }
        }
      });
      refreshNotifications(false);
      var b = $('#logoutBtn');
      if (b) b.addEventListener('click', function () {
        setApiToken(null); user = null;
        try { localStorage.removeItem(LS_USER); } catch (e) {}
        renderAuthArea();
        location.hash = '#/';
      });
    } else {
      el.innerHTML = '<a class="btn btn-ghost btn-sm" href="#/login">Log in</a>';
    }
  }

  /* ---------- Icons (inline SVG, stroke currentColor) ---------- */
  function ic(paths, filled) {
    return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" ' +
      (filled ? 'fill="currentColor" stroke="none"' : 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"') +
      '>' + paths + '</svg>';
  }
  var ICON = {
    play: ic('<path d="M8 5.5v13l11-6.5z"/>', true),
    pause: ic('<rect x="6.5" y="5" width="3.6" height="14" rx="1"/><rect x="13.9" y="5" width="3.6" height="14" rx="1"/>', true),
    replay: ic('<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>'),
    back10: ic('<path d="M4.5 8.5A8.5 8.5 0 1 1 3.5 13"/><path d="M3.6 3.8v4.8h4.8"/><text x="12.2" y="15.6" font-size="8" font-weight="700" fill="currentColor" stroke="none" text-anchor="middle" font-family="inherit">10</text>'),
    fwd10: ic('<path d="M19.5 8.5A8.5 8.5 0 1 0 20.5 13"/><path d="M20.4 3.8v4.8h-4.8"/><text x="11.8" y="15.6" font-size="8" font-weight="700" fill="currentColor" stroke="none" text-anchor="middle" font-family="inherit">10</text>'),
    vol: ic('<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15 9.5a3.7 3.7 0 0 1 0 5"/><path d="M17.5 7a7.4 7.4 0 0 1 0 10"/>'),
    mute: ic('<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9.5l5 5"/><path d="M20.5 9.5l-5 5"/>'),
    full: ic('<path d="M4 9V4h5"/><path d="M20 9V4h-5"/><path d="M4 15v5h5"/><path d="M20 15v5h-5"/>'),
    cc: ic('<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><text x="12" y="15.8" font-size="8.5" font-weight="700" fill="currentColor" stroke="none" text-anchor="middle" font-family="inherit">CC</text>'),
    list: ic('<path d="M8.5 7h12"/><path d="M8.5 12h12"/><path d="M8.5 17h12"/><circle cx="4.4" cy="7" r="1.15" fill="currentColor" stroke="none"/><circle cx="4.4" cy="12" r="1.15" fill="currentColor" stroke="none"/><circle cx="4.4" cy="17" r="1.15" fill="currentColor" stroke="none"/>'),
    check: ic('<path d="M4.5 12.5l5 5L19.5 7"/>'),
    x: ic('<path d="M5.5 5.5l13 13"/><path d="M18.5 5.5l-13 13"/>'),
    alert: ic('<path d="M12 4L2.8 20h18.4z"/><path d="M12 10v4"/><circle cx="12" cy="17.2" r=".4" fill="currentColor"/>'),
    info: ic('<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><circle cx="12" cy="8" r=".5" fill="currentColor"/>'),
    search: ic('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>'),
    chev: ic('<path d="M9 5l7 7-7 7"/>'),
    flag: ic('<path d="M5 21V4"/><path d="M5 4.5c4-2 7 2 12 0v9c-5 2-8-2-12 0" fill="currentColor" stroke="none" opacity=".9"/>', false),
    clock: ic('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>'),
    lock: ic('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
    users: ic('<circle cx="9" cy="8.5" r="3.5"/><path d="M3 20c1.2-3.2 3.4-4.5 6-4.5s4.8 1.3 6 4.5"/><circle cx="17" cy="9.5" r="2.6"/><path d="M17.5 15.7c2 .3 3.2 1.6 3.9 4.3"/>'),
    bell: ic('<path d="M6 9a6 6 0 1 1 12 0c0 5 1.5 6.5 1.5 6.5h-15S6 14 6 9z"/><path d="M10 19a2.2 2.2 0 0 0 4 0"/>'),
    download: ic('<path d="M12 4v11"/><path d="M6.5 10.5L12 16l5.5-5.5"/><path d="M4 20h16"/>'),
    link: ic('<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.7 1.7"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.7-1.7"/>'),
    spark: ic('<path d="M12 3l1.8 6.2L20 11l-6.2 1.8L12 19l-1.8-6.2L4 11l6.2-1.8z"/>', true),
    book: ic('<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.7A2.7 2.7 0 0 0 4 20.7z"/><path d="M4 18.5A2.5 2.5 0 0 1 6.5 16H20"/>'),
    chat: ic('<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.5 0-3-.4-4.3-1.1L3 20l1.1-5.2A8.5 8.5 0 1 1 21 11.5z"/>'),
    clip: ic('<path d="M20 12.5l-8.4 8.4a5 5 0 0 1-7.1-7.1L15 3.3a3.3 3.3 0 0 1 4.7 4.7L9.4 18.3a1.7 1.7 0 0 1-2.4-2.4l8.9-8.9"/>'),
    send: ic('<path d="M21 3L10 14"/><path d="M21 3l-7 18-4-7-7-4z"/>')
  };
  function iconBtn(cls, label, inner, extra) {
    return '<button type="button" class="ctl-btn ' + (cls || '') + '" aria-label="' + esc(label) + '" ' + (extra || '') + '>' + inner + '</button>';
  }

  /* ---------- Data helpers ---------- */
  function subjectOf(id) { return DATA.subjects[id] || null; }
  function findCourse(id) {
    var found = null;
    DATA.faculties.forEach(function (f) { f.courses.forEach(function (c) { if (c.id === id) found = { faculty: f, course: c }; }); });
    return found;
  }
  function courseSubjects(course) { return (course.subjects || []).map(subjectOf).filter(Boolean); }
  function recommendedYears(subject) {
    var counts = {};
    (subject.topics || []).forEach(function (t) { (t.questions || []).forEach(function (q) { counts[q.yearTag] = (counts[q.yearTag] || 0) + 1; }); });
    return Object.keys(counts).sort();
  }
  function topicStats(sid, t) {
    var done = 0, att = 0, corr = 0;
    (t.questions || []).forEach(function (q, qi) {
      var p = progress.answered[sid + ':' + t.id + ':' + qi];
      if (p != null) { done++; att++; if (p === q.answer) corr++; }
    });
    return { done: done, total: (t.questions || []).length, att: att, corr: corr, pct: progressPct(done, (t.questions || []).length), acc: att ? Math.round(corr / att * 100) : null };
  }
  function subjectStats(sid) {
    var s = subjectOf(sid), done = 0, total = 0, att = 0, corr = 0, topicsDone = 0;
    s.topics.forEach(function (t) {
      var ts = topicStats(sid, t);
      done += ts.done; total += ts.total; att += ts.att; corr += ts.corr;
      if (progress.completedTopics[t.id]) topicsDone++;
    });
    return { done: done, total: total, att: att, corr: corr, pct: progressPct(done, total), acc: att ? Math.round(corr / att * 100) : null, topicsDone: topicsDone, topicTotal: s.topics.length };
  }
  function progressPct(done, total) { return total ? Math.round((done / total) * 100) : 0; }
  /* ---------- Topic status + next-step suggestions ---------- */
  function topicStatus(sid, t) {
    if (!sid || !t || !t.id) return 'notstarted';
    if ((progress.completedTopics || {})[t.id]) return 'completed';
    var key = sid + ':' + t.id;
    if (((progress.video || {})[key] || 0) > 5) return 'inprogress';
    var answered = progress.answered || {};
    for (var ak in answered) {
      if (Object.prototype.hasOwnProperty.call(answered, ak) && ak.indexOf(key + ':') === 0) return 'inprogress';
    }
    var work = progress.work || {};
    for (var wk in work) {
      if (Object.prototype.hasOwnProperty.call(work, wk) && wk.indexOf(key + ':ex') === 0 && work[wk] && String(work[wk]).trim()) return 'inprogress';
    }
    return 'notstarted';
  }
  function lessonProgressPct(sid, t) {
    // Rough in-progress share only, rounded to the nearest 10 so it never looks precise.
    // Video seconds are not comparable across players (animated film 0-240s vs real
    // videos in real seconds with unknown duration), so a started video (over 5s)
    // counts as one whole component instead of a percentage; the other components
    // are answered-question share and exercise-attempted share.
    if (!sid || !t) return 0;
    var status = topicStatus(sid, t);
    if (status === 'completed') return 100;
    if (status !== 'inprogress') return 0;
    var ts = topicStats(sid, t);
    var parts = [];
    if (ts.total > 0) parts.push(ts.done / ts.total);
    var exercises = t.exercises || [];
    if (exercises.length) {
      var work = progress.work || {}, attempted = 0;
      exercises.forEach(function (ex, ei) {
        var v = work[sid + ':' + t.id + ':ex' + ei];
        if (v && String(v).trim()) attempted++;
      });
      parts.push(attempted / exercises.length);
    }
    if (((progress.video || {})[sid + ':' + t.id] || 0) > 5) parts.push(1);
    if (!parts.length) return 0;
    var sum = 0;
    parts.forEach(function (p) { sum += p; });
    var rough = Math.round((sum / parts.length) * 10) * 10;
    return Math.max(10, Math.min(90, rough));
  }
  function topicStatusCounts(sid) {
    var counts = { completed: 0, inprogress: 0, notstarted: 0, total: 0 };
    var s = subjectOf(sid);
    if (!s) return counts;
    (s.topics || []).forEach(function (t) { counts[topicStatus(sid, t)]++; counts.total++; });
    return counts;
  }
  function subjectStatusText(sid) {
    var c = topicStatusCounts(sid), parts = [];
    if (c.completed) parts.push(c.completed + ' completed');
    if (c.inprogress) parts.push(c.inprogress + ' in progress');
    if (c.notstarted) parts.push(c.notstarted + ' not started');
    return parts.join(', ');
  }
  function statusTagHTML(sid, t) {
    var status = topicStatus(sid, t);
    if (status === 'completed') return '<span class="tag ok">' + ICON.check + 'Completed</span>';
    if (status === 'inprogress') return '<span class="tag progress">In progress</span>';
    return '';
  }
  function suggestNext() {
    var subjects = [];
    var taken = user && user.courseId ? findCourse(user.courseId) : null;
    if (taken) subjects = courseSubjects(taken.course);
    else Object.keys(DATA.subjects).forEach(function (sid) { var s = subjectOf(sid); if (s) subjects.push(s); });
    var inProg = null, weakBest = null, firstStart = null;
    subjects.forEach(function (s) {
      (s.topics || []).forEach(function (t) {
        var ts = topicStats(s.id, t);
        var status = topicStatus(s.id, t);
        if (status === 'inprogress' && (!inProg || ts.done > inProg.ts.done)) inProg = { s: s, t: t, ts: ts };
        if (status === 'notstarted' && !firstStart) firstStart = { s: s, t: t, ts: ts };
        if (ts.att >= 2 && ts.acc != null && ts.acc < 60 && (!weakBest || ts.acc < weakBest.ts.acc)) weakBest = { s: s, t: t, ts: ts };
      });
    });
    function pick(x, kind, reason) {
      return { subjectId: x.s.id, topicId: x.t.id, topicName: x.t.name, subjectName: x.s.name, reason: reason, kind: kind };
    }
    if (inProg) return pick(inProg, 'continue', 'Continue where you left off');
    if (weakBest) return pick(weakBest, 'weak', 'Weakest topic — practise to improve (' + weakBest.ts.acc + '% accuracy)');
    if (firstStart) return pick(firstStart, 'start', 'Start here next');
    return null;
  }
  function suggestionCardHTML(sug) {
    if (!sug || !sug.topicId) return '';
    var pctLine = '';
    var s = subjectOf(sug.subjectId), t = null;
    if (s) (s.topics || []).forEach(function (x) { if (x.id === sug.topicId) t = x; });
    if (s && t && topicStatus(s.id, t) === 'inprogress') {
      var p = lessonProgressPct(s.id, t);
      if (p > 0) pctLine = '<p class="small muted sugg-pct">About ' + p + '% through this topic.</p>';
    }
    return '<aside class="sugg-card" aria-label="Suggested next step"><p class="sugg-kicker">Suggested next step</p>' +
      '<h3>' + esc(sug.topicName) + '</h3><p class="sugg-meta">' + esc(sug.subjectName) + ', ' + esc(sug.reason) + '</p>' + pctLine +
      '<p class="actions"><a class="btn btn-primary btn-sm" href="#/subjects/' + esc(sug.subjectId) + '/topics/' + esc(sug.topicId) + '">Open lesson</a></p></aside>';
  }
  var lessonSuggObserver = null;
  function fillLessonSuggestion() {
    function fillEl() {
      var el = document.getElementById('lessonSuggestion');
      if (!el || el.querySelector('.sugg-card')) return !!el;
      var sug = suggestNext();
      if (sug) el.innerHTML = suggestionCardHTML(sug);
      return !!el;
    }
    if (fillEl()) return;
    if (lessonSuggObserver || typeof MutationObserver === 'undefined' || !document.body) return;
    lessonSuggObserver = new MutationObserver(function () { fillEl(); });
    lessonSuggObserver.observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fillLessonSuggestion);
  else fillLessonSuggestion();
  function totalQuestions() {
    var n = 0;
    Object.keys(DATA.subjects).forEach(function (sid) { DATA.subjects[sid].topics.forEach(function (t) { n += (t.questions || []).length; }); });
    return n;
  }
  function progressBar(pct, amber, label) {
    return '<span class="progress' + (amber ? ' amber' : '') + '" role="progressbar" aria-label="' + esc(label || 'Progress') + '" aria-valuenow="' + pct + '" aria-valuemin="0" aria-valuemax="100"><i data-fill="' + (pct / 100) + '" style="--fill:' + (pct / 100) + '"></i></span>';
  }
  function crumb(items) {
    return '<nav class="breadcrumb" aria-label="Breadcrumb">' + items.map(function (it, i) {
      var sep = i > 0 ? '<span class="crumb-sep" aria-hidden="true">/</span>' : '';
      if (i === items.length - 1) return sep + '<span aria-current="page">' + esc(it.label) + '</span>';
      return sep + '<a href="' + esc(it.href) + '">' + esc(it.label) + '</a>';
    }).join('') + '</nav>';
  }
  function notice(kind, html) {
    var icon = kind === 'err' ? ICON.x : kind === 'warn' ? ICON.alert : ICON.check;
    return '<div class="notice ' + kind + '" role="' + (kind === 'err' ? 'alert' : 'status') + '">' + icon + '<span>' + html + '</span></div>';
  }

  /* ---------- Player scenes (SVG lesson film) ---------- */
  function ticks(x1, x2, y) {
    var out = '';
    for (var x = x1; x <= x2; x += 80) out += '<line x1="' + x + '" y1="' + (y - 7) + '" x2="' + x + '" y2="' + (y + 7) + '"/>';
    return out;
  }
  function sceneDefs(uid) {
    return '<defs>' +
      '<linearGradient id="sky-' + uid + '" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" style="stop-color:var(--mint)"/><stop offset="1" style="stop-color:var(--paper)"/></linearGradient>' +
      '<pattern id="grid-' + uid + '" width="44" height="44" patternUnits="userSpaceOnUse">' +
      '<path d="M44 0H0V44" fill="none" style="stroke:var(--line)" stroke-width="1"/></pattern>' +
      '<marker id="arr-' + uid + '" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">' +
      '<path d="M0 0L10 5L0 10z" style="fill:var(--green)"/></marker>' +
      '<marker id="arrA-' + uid + '" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">' +
      '<path d="M0 0L10 5L0 10z" style="fill:var(--amber)"/></marker>' +
      '</defs>';
  }
  function sceneMotion(uid) {
    return sceneDefs(uid) +
      '<rect width="800" height="450" fill="url(#sky-' + uid + ')"/><rect width="800" height="450" fill="url(#grid-' + uid + ')"/>' +
      '<g class="sc-body">' +
      '<line class="sc-force" x1="-120" y1="316" x2="-6" y2="316" stroke-width="6" style="stroke:var(--green)" marker-end="url(#arr-' + uid + ')" opacity="0"/>' +
      '<text class="sc-force-t" x="-64" y="300" text-anchor="middle" font-size="19" font-weight="700" style="fill:var(--green);font-family:var(--font-head)" opacity="0">F</text>' +
      '<rect x="0" y="288" width="88" height="50" rx="11" style="fill:var(--ink-green)"/>' +
      '<text x="44" y="320" text-anchor="middle" font-size="17" font-weight="700" style="fill:var(--surface);font-family:var(--font-head)">4 kg</text>' +
      '<text class="sc-formula" x="400" y="150" text-anchor="middle" font-size="34" font-weight="700" style="fill:var(--ink-green);font-family:var(--font-head)" opacity="0">momentum = mass × velocity</text>' +
      '<circle cx="22" cy="342" r="11" style="fill:var(--amber)"/><circle cx="66" cy="342" r="11" style="fill:var(--amber)"/>' +
      '<line class="sc-acc" x1="10" y1="258" x2="120" y2="258" stroke-width="5" stroke-dasharray="10 8" style="stroke:var(--amber)" marker-end="url(#arrA-' + uid + ')" opacity="0"/>' +
      '<text class="sc-acc-t" x="65" y="246" text-anchor="middle" font-size="18" font-weight="700" style="fill:var(--warn);font-family:var(--font-head)" opacity="0">a</text>' +
      '<line class="sc-vel" x1="92" y1="306" x2="220" y2="306" stroke-width="6" style="stroke:var(--green)" marker-end="url(#arr-' + uid + ')" opacity="0"/>' +
      '<text class="sc-vel-t" x="156" y="290" text-anchor="middle" font-size="18" font-weight="700" style="fill:var(--green);font-family:var(--font-head)" opacity="0">v = 5 m/s</text>' +
      '</g>' +
      '<line x1="40" y1="354" x2="760" y2="354" stroke-width="3" style="stroke:var(--line-strong)"/>' +
      '<g style="stroke:var(--line-strong)" stroke-width="2">' + ticks(60, 740, 354) + '</g>' +
      '<text x="770" y="380" text-anchor="end" font-size="15" style="fill:var(--muted);font-family:var(--font-mono)">distance</text>';
  }
  function sceneWaves(uid) {
    var d = 'M70 225';
    for (var x = 70; x <= 730; x += 10) { var y = 225 - Math.round(Math.sin((x - 70) / 660 * Math.PI * 6) * 62); d += ' L' + x + ' ' + y; }
    return sceneDefs(uid) +
      '<rect width="800" height="450" fill="url(#sky-' + uid + ')"/><rect width="800" height="450" fill="url(#grid-' + uid + ')"/>' +
      '<line x1="70" y1="225" x2="740" y2="225" stroke-width="2" stroke-dasharray="8 7" style="stroke:var(--line-strong)"/>' +
      '<path class="sc-wave" d="' + d + '" fill="none" stroke-width="6" stroke-linecap="round" style="stroke:var(--green)"/>' +
      '<line class="sc-playhead" x1="70" y1="110" x2="70" y2="340" stroke-width="3" style="stroke:var(--amber)"/>' +
      '<circle cx="43" cy="225" r="17" style="fill:var(--ink-green)"/><text x="43" y="231" text-anchor="middle" font-size="14" font-weight="700" style="fill:var(--surface);font-family:var(--font-head)">S</text>' +
      '<line x1="762" y1="163" x2="762" y2="225" stroke-width="4" style="stroke:var(--amber)"/><text x="762" y="148" text-anchor="middle" font-size="17" font-weight="700" style="fill:var(--warn);font-family:var(--font-head)">A</text>' +
      '<line x1="180" y1="368" x2="400" y2="368" stroke-width="3" style="stroke:var(--green)"/><line x1="180" y1="360" x2="180" y2="376" stroke-width="3" style="stroke:var(--green)"/><line x1="400" y1="360" x2="400" y2="376" stroke-width="3" style="stroke:var(--green)"/>' +
      '<text x="290" y="396" text-anchor="middle" font-size="17" font-weight="700" style="fill:var(--green);font-family:var(--font-head)">λ wavelength</text>';
  }
  function sceneElectricity(uid) {
    return sceneDefs(uid) +
      '<rect width="800" height="450" fill="url(#sky-' + uid + ')"/><rect width="800" height="450" fill="url(#grid-' + uid + ')"/>' +
      '<rect x="110" y="95" width="580" height="240" rx="36" fill="none" stroke-width="6" style="stroke:var(--ink-green)"/>' +
      '<rect x="330" y="322" width="140" height="26" rx="6" style="fill:var(--paper);stroke:var(--line-strong)" stroke-width="2"/>' +
      '<line x1="368" y1="328" x2="368" y2="342" stroke-width="6" style="stroke:var(--danger)"/><line x1="384" y1="324" x2="384" y2="346" stroke-width="4" style="stroke:var(--ink-green)"/>' +
      '<rect x="402" y="328" width="26" height="12" rx="3" style="fill:var(--amber)"/>' +
      '<text x="416" y="374" text-anchor="middle" font-size="15" style="fill:var(--muted);font-family:var(--font-mono)">cell</text>' +
      '<g class="sc-rays" opacity=".25" style="stroke:var(--amber)" stroke-width="4" stroke-linecap="round">' +
      '<line x1="400" y1="58" x2="400" y2="38"/><line x1="356" y1="70" x2="342" y2="52"/><line x1="444" y1="70" x2="458" y2="52"/><line x1="338" y1="98" x2="318" y2="90"/><line x1="462" y1="98" x2="482" y2="90"/></g>' +
      '<circle class="sc-bulb" cx="400" cy="95" r="27" opacity=".3" style="fill:var(--amber);stroke:var(--warn)" stroke-width="4"/>' +
      '<text x="400" y="102" text-anchor="middle" font-size="17" font-weight="700" style="fill:var(--stage);font-family:var(--font-head)">R</text>' +
      '<g class="sc-switch"><circle cx="690" cy="215" r="7" style="fill:var(--ink-green)"/><line class="sc-lever" x1="690" y1="215" x2="690" y2="160" stroke-width="6" stroke-linecap="round" style="stroke:var(--ink-green)"/></g>' +
      '<circle class="sc-dot" cy="95" r="8" style="fill:var(--amber)"/><circle class="sc-dot" cy="95" r="8" style="fill:var(--amber)"/><circle class="sc-dot" cy="95" r="8" style="fill:var(--amber)"/>' +
      '<text x="400" y="428" text-anchor="middle" font-size="15" style="fill:var(--muted);font-family:var(--font-mono)">V = IR</text>';
  }
  function sceneGeneric(uid) {
    return sceneDefs(uid) +
      '<rect width="800" height="450" fill="url(#sky-' + uid + ')"/><rect width="800" height="450" fill="url(#grid-' + uid + ')"/>' +
      '<line x1="90" y1="360" x2="720" y2="360" stroke-width="3" style="stroke:var(--line-strong)"/>' +
      '<line x1="90" y1="360" x2="90" y2="80" stroke-width="3" style="stroke:var(--line-strong)"/>' +
      '<path class="sc-curve" d="M90 360 Q360 330 700 95" fill="none" stroke-width="6" stroke-linecap="round" pathLength="100" style="stroke:var(--green)"/>' +
      '<circle class="sc-pt" cx="90" cy="360" r="10" style="fill:var(--amber);stroke:var(--surface)" stroke-width="3"/>' +
      '<g class="sc-spark"><path d="M0 -16 L3.5 -3.5 L16 0 L3.5 3.5 L0 16 L-3.5 3.5 L-16 0 L-3.5 -3.5 Z" style="fill:var(--amber)"/></g>';
  }
  function sceneFor(topicId, uid) {
    if (topicId === 'phy-motion') return { type: 'motion', svg: sceneMotion(uid) };
    if (topicId === 'phy-waves') return { type: 'waves', svg: sceneWaves(uid) };
    if (topicId === 'phy-electricity') return { type: 'electricity', svg: sceneElectricity(uid) };
    return { type: 'generic', svg: sceneGeneric(uid) };
  }
  function renderScene(root, t, dur, chapterIdx) {
    if (!root) return;
    var sceneEl = root.querySelector('svg.scene');
    if (!sceneEl) return;
    var type = sceneEl.getAttribute('data-scene');
    var p = dur ? Math.min(1, Math.max(0, t / dur)) : 0;
    function set(el, attr, val) { if (el) el.setAttribute(attr, val); }
    function setOp(sel, v) { $all(sel, sceneEl).forEach(function (el) { el.setAttribute('opacity', v); }); }
    if (type === 'motion') {
      var body = $('.sc-body', sceneEl);
      var bx = 24 + p * 500;
      if (body) body.setAttribute('transform', 'translate(' + bx + ' 0)');
      var vlen = 90 + p * 140;
      set($('.sc-vel', sceneEl), 'x2', 92 + vlen);
      set($('.sc-vel', sceneEl), 'opacity', chapterIdx >= 1 ? 1 : 0);
      set($('.sc-vel-t', sceneEl), 'x', 92 + vlen / 2);
      set($('.sc-vel-t', sceneEl), 'opacity', chapterIdx >= 1 ? 1 : 0);
      setOp('.sc-formula', chapterIdx >= 1 ? 1 : 0);
      setOp('.sc-force,.sc-force-t', chapterIdx >= 2 ? 1 : 0);
      setOp('.sc-acc,.sc-acc-t', chapterIdx >= 3 ? 1 : 0);
    } else if (type === 'waves') {
      var ph = $('.sc-playhead', sceneEl);
      var px = 70 + p * 660;
      set(ph, 'x1', px); set(ph, 'x2', px);
      set($('.sc-wave', sceneEl), 'stroke-dashoffset', -(t * 3 % 44));
      var wave = $('.sc-wave', sceneEl);
      if (wave && chapterIdx >= 1) { wave.setAttribute('stroke-dasharray', 'none'); }
    } else if (type === 'electricity') {
      var on = chapterIdx >= 1;
      var glow = on ? (0.45 + 0.55 * Math.min(1, p * 2.2)) : 0.28;
      set($('.sc-bulb', sceneEl), 'opacity', glow);
      set($('.sc-rays', sceneEl), 'opacity', on ? glow : 0.25);
      var lever = $('.sc-lever', sceneEl);
      if (lever) lever.setAttribute('transform', 'rotate(' + (chapterIdx >= 2 ? -38 : 0) + ' 690 215)');
      $all('.sc-dot', sceneEl).forEach(function (dot, i) {
        var cx = 130 + ((t * 55 + i * 170) % 540);
        dot.setAttribute('cx', on ? cx : 130 + i * 170);
        dot.setAttribute('opacity', on ? 1 : 0.35);
      });
    } else {
      var cx2 = (1 - p) * (1 - p) * 90 + 2 * (1 - p) * p * 360 + p * p * 700;
      var cy2 = (1 - p) * (1 - p) * 360 + 2 * (1 - p) * p * 330 + p * p * 95;
      set($('.sc-pt', sceneEl), 'cx', cx2); set($('.sc-pt', sceneEl), 'cy', cy2);
      var spark = $('.sc-spark', sceneEl);
      if (spark) spark.setAttribute('transform', 'translate(' + cx2 + ' ' + (cy2 - 26) + ')');
      var curve = $('.sc-curve', sceneEl);
      if (curve) curve.setAttribute('stroke-dasharray', (p * 100) + ' 100');
    }
  }

  /* ---------- Player engine ---------- */
  var playerState = null;
  var timers = [];
  function every(fn, ms) { var id = setInterval(fn, ms); timers.push(id); return id; }
  function cleanupTransient() {
    timers.forEach(clearInterval); timers = [];
    $all('video').forEach(function (v) { try { v.pause(); } catch (e) {} });
    if (playerState) {
      if (playerState.raf) cancelAnimationFrame(playerState.raf);
      if (playerState.observer) playerState.observer.disconnect();
      if (playerState.audioCtx) { try { playerState.audioCtx.close(); } catch (e) {} }
      playerState = null;
    }
    var mini = $('#miniplayerRoot'); if (mini) mini.innerHTML = '';
  }
  function lessonSentences(text) {
    var parts = String(text || '').split(/(?<=[.!?])\s+/).map(function (s) { return s.trim(); }).filter(Boolean);
    return parts.length ? parts : [String(text || '')];
  }
  function buildTimeline(t) {
    var sents = lessonSentences(t.lesson);
    var lines = sents.map(function (text, i) {
      return { at: Math.round((i / Math.max(1, sents.length)) * (FILM_LEN - 14)), text: text };
    });
    var names = ['Introduction', 'Core ideas', 'Worked example', 'Common mistakes', 'Summary'];
    var fracs = [0, 0.18, 0.42, 0.64, 0.84];
    var chapters = names.map(function (n, i) { return { title: n, at: Math.round(fracs[i] * FILM_LEN) }; });
    return { lines: lines, chapters: chapters };
  }
  function chapterAt(P, time) {
    var idx = 0;
    P.timeline.chapters.forEach(function (c, i) { if (time >= c.at) idx = i; });
    return idx;
  }
  function lineAt(P, time) {
    var idx = 0;
    P.timeline.lines.forEach(function (l, i) { if (time >= l.at) idx = i; });
    return idx;
  }
  function tickSound(P) {
    try { if (localStorage.getItem('scienceprep_sound_v1') === 'off') return; } catch (e) {}
    if (P.muted || P.vol <= 0.01) return;
    try {
      if (!P.audioCtx) P.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      var ctx = P.audioCtx, o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 660; o.type = 'sine';
      g.gain.value = 0.05 * P.vol;
      o.connect(g); g.connect(ctx.destination);
      o.start(); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.12);
      o.stop(ctx.currentTime + 0.13);
    } catch (e) {}
  }
  function playerUI(P, force) {
    var player = P.root; if (!player) return;
    var p = P.t / FILM_LEN;
    var buf = Math.min(1, p + 0.14 + P.t * 0.001);
    $all('.seek-played', player).forEach(function (el) { el.style.width = (p * 100) + '%'; });
    $all('.seek-buffered', player).forEach(function (el) { el.style.width = (buf * 100) + '%'; });
    $all('.seek-handle', player).forEach(function (el) { el.style.left = (p * 100) + '%'; });
    var seek = $('.seek', player);
    if (seek) { seek.setAttribute('aria-valuenow', Math.round(P.t)); seek.setAttribute('aria-valuetext', fmtTime(P.t) + ' of ' + fmtTime(FILM_LEN)); }
    $all('.time-cur', player).forEach(function (el) { el.textContent = fmtTime(P.t); });
    var ci = chapterAt(P, P.t), li = lineAt(P, P.t);
    if (force || ci !== P.lastChapter) {
      P.lastChapter = ci;
      var chip = $('.chapter-chip', player); if (chip) chip.textContent = P.timeline.chapters[ci].title;
      $all('[data-chapter-btn]', document).forEach(function (b, i) {
        var on = i === ci;
        b.classList.toggle('active', on); b.setAttribute('aria-current', on ? 'true' : 'false');
      });
      if (!force && P.playing && P.started) tickSound(P);
    }
    if (force || li !== P.lastLine) {
      P.lastLine = li;
      var cap = $('.caption-pill', player);
      if (cap) cap.textContent = P.timeline.lines[li] ? P.timeline.lines[li].text : '';
      $all('[data-line-btn]', document).forEach(function (b, i) { b.classList.toggle('active', i === li); });
      var activeLine = $('[data-line-btn="' + li + '"]');
      if (activeLine && P.playing) activeLine.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
    }
    [player, $('#miniplayerRoot')].forEach(function (scope) {
      if (!scope) return;
      $all('.stage', scope).forEach(function (st) { renderScene(st, P.t, FILM_LEN, ci); });
    });
  }
  function setPlaying(P, on) {
    P.playing = on; P.started = true;
    var player = P.root;
    player.classList.toggle('chrome-hidden', false);
    var poster = $('.poster', player); if (poster) poster.hidden = true;
    var center = $('.center-play', player); if (center) center.hidden = on;
    $all('[data-pp-icon]', player).forEach(function (el) { el.innerHTML = on ? ICON.pause : ICON.play; });
    $all('[data-pp-icon]', $('#miniplayerRoot') || document).forEach(function (el) { el.innerHTML = on ? ICON.pause : ICON.play; });
    $('#miniplayerRoot') && $all('[data-pp-icon]', $('#miniplayerRoot')).forEach(function (el) { el.innerHTML = on ? ICON.pause : ICON.play; });
    if (on) {
      player.classList.remove('chrome-hidden');
      P.lastTs = performance.now();
      cancelAnimationFrame(P.raf);
      var step = function (now) {
        if (!playerState || playerState !== P || !P.playing) return;
        var dt = Math.min(0.1, (now - P.lastTs) / 1000); P.lastTs = now;
        P.t += dt * P.rate;
        if (P.t >= FILM_LEN) { P.t = FILM_LEN; playerUI(P, true); endPlayer(P); return; }
        playerUI(P, false);
        P.raf = requestAnimationFrame(step);
      };
      P.raf = requestAnimationFrame(step);
      P.hideTimer = setTimeout(function () { if (P.playing) player.classList.add('chrome-hidden'); }, 2600);
    } else {
      cancelAnimationFrame(P.raf);
      clearTimeout(P.hideTimer);
      player.classList.remove('chrome-hidden');
      saveVideoPos(P);
    }
  }
  function saveVideoPos(P) {
    progress.video = progress.video || {};
    progress.video[P.key] = Math.round(P.t);
    saveProgress();
  }
  function endPlayer(P) {
    P.playing = false;
    saveVideoPos(P);
    var over = $('.ended-overlay', P.root); if (over) over.hidden = false;
    $all('[data-pp-icon]', P.root).forEach(function (el) { el.innerHTML = ICON.play; });
    var center = $('.center-play', P.root); if (center) center.hidden = true;
  }
  function seekTo(P, time) {
    P.t = Math.min(FILM_LEN, Math.max(0, time));
    var over = $('.ended-overlay', P.root); if (over && P.t < FILM_LEN) over.hidden = true;
    playerUI(P, true);
    saveVideoPos(P);
  }
  function playerHTML(s, t, P) {
    var tl = P.timeline;
    var resume = progress.video[P.key] || 0;
    var uid = 'a';
    var scene = sceneFor(t.id, uid);
    var miniScene = sceneFor(t.id, 'b');
    var marks = tl.chapters.map(function (c) {
      return '<span class="seek-mark" style="left:' + (c.at / FILM_LEN * 100) + '%" title="' + esc(c.title) + ' ' + fmtTime(c.at) + '"></span>';
    }).join('');
    var controls =
      iconBtn('', 'Back 10 seconds', ICON.back10, 'data-act="back10"') +
      iconBtn('', 'Play or pause', '<span data-pp-icon>' + ICON.play + '</span>', 'data-act="pp"') +
      iconBtn('', 'Forward 10 seconds', ICON.fwd10, 'data-act="fwd10"') +
      '<span class="timecode"><b class="time-cur">' + fmtTime(resume) + '</b> / ' + fmtTime(FILM_LEN) + '</span>' +
      '<div class="seek-zone"><div class="seek" role="slider" tabindex="0" aria-label="Seek" aria-valuemin="0" aria-valuemax="' + FILM_LEN + '" aria-valuenow="' + resume + '" aria-valuetext="' + fmtTime(resume) + ' of ' + fmtTime(FILM_LEN) + '">' +
      '<div class="seek-track"><div class="seek-buffered"></div><div class="seek-played"></div>' + marks + '<div class="seek-handle"></div></div></div></div>' +
      '<span data-vol-wrap>' + iconBtn('', 'Mute or unmute', '<span data-vol-icon>' + ICON.vol + '</span>', 'data-act="mute"') + '</span>' +
      '<input class="vol" type="range" min="0" max="100" value="80" aria-label="Volume" data-vol>' +
      '<select class="speed-select" aria-label="Playback speed" data-speed>' +
      [0.75, 1, 1.25, 1.5, 2].map(function (r) { return '<option value="' + r + '"' + (r === 1 ? ' selected' : '') + '>' + r + '×</option>'; }).join('') +
      '</select>' +
      iconBtn('', 'Toggle captions', ICON.cc, 'data-act="cc" aria-pressed="true"') +
      iconBtn('', 'Go to transcript', ICON.list, 'data-act="transcript"') +
      iconBtn('', 'Fullscreen', ICON.full, 'data-act="full"');
    return '' +
    '<div id="miniplayerRoot"></div>' +
    '<div class="player" data-player tabindex="0" role="group" aria-label="Lesson film player. Space plays or pauses. Left and right arrows seek. M mutes. C toggles captions. F fullscreen.">' +
      '<div class="stage" data-stage>' +
        '<svg class="scene" data-scene="' + scene.type + '" viewBox="0 0 800 450" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' + scene.svg + '</svg>' +
        '<span class="chapter-chip">' + esc(tl.chapters[0].title) + '</span>' +
        '<div class="caption-pill" aria-live="off">' + esc(tl.lines[0] ? tl.lines[0].text : '') + '</div>' +
        '<button type="button" class="poster" data-poster aria-label="Play lesson film for ' + esc(t.name) + '">' +
          '<span class="big-play">' + ICON.play + '</span>' +
          '<span class="poster-title">' + esc(t.name) + '</span>' +
          '<span class="poster-sub">' + (resume > 5 ? 'Continue watching from ' + fmtTime(resume) + '. Chapters and a synced transcript are below the player.' : 'Animated lesson film with chapters, captions and a synced transcript. Keyboard: Space, arrows, M, C, F.') + '</span>' +
        '</button>' +
        (resume > 5 ? '<span class="resume-badge">Continue from ' + fmtTime(resume) + '</span>' : '') +
        '<span class="duration-badge">' + fmtTime(FILM_LEN) + '</span>' +
        '<button type="button" class="big-play center-play" data-act="pp" aria-label="Play" hidden style="position:absolute;inset:0;margin:auto;border:0;cursor:pointer">' + ICON.play + '</button>' +
        '<div class="ended-overlay" hidden>' +
          '<h3>Lesson film finished</h3><p style="color:var(--on-stage-muted);margin:0">Replay it, or move on to practice below.</p>' +
          '<span style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center"><button type="button" class="btn btn-primary btn-sm" data-act="replay">Watch again</button>' +
          '<a class="btn btn-ghost btn-sm" href="#/subjects/' + esc(s.id) + '">Practice this topic</a></span>' +
        '</div>' +
      '</div>' +
      '<div class="controls">' + controls + '</div>' +
      '<span class="sr-only" data-mini-scene style="display:none"><svg class="scene" data-scene="' + miniScene.type + '" viewBox="0 0 800 450" aria-hidden="true">' + miniScene.svg + '</svg></span>' +
    '</div>';
  }
  function showMiniplayer(P, s, t) {
    var root = $('#miniplayerRoot'); if (!root || root.dataset.on) return;
    root.dataset.on = '1';
    root.innerHTML = '<div class="miniplayer" role="group" aria-label="Mini lesson player">' +
      '<div class="stage" data-stage><svg class="scene" data-scene="' + sceneFor(t.id, 'b').type + '" viewBox="0 0 800 450" preserveAspectRatio="xMidYMid meet" aria-hidden="true">' + sceneFor(t.id, 'b').svg + '</svg></div>' +
      '<div class="mini-bar-row">' +
      iconBtn('', 'Play or pause', '<span data-pp-icon>' + (P.playing ? ICON.pause : ICON.play) + '</span>', 'data-act="pp"') +
      '<span class="grow">' + esc(t.name) + '</span>' +
      '<span class="timecode"><b class="time-cur">' + fmtTime(P.t) + '</b> / ' + fmtTime(FILM_LEN) + '</span>' +
      iconBtn('', 'Close mini player and pause', ICON.x, 'data-act="mini-close"') +
      '</div></div>';
    playerUI(P, true);
  }
  function bindPlayer(s, t, opts) {
    var root = $('[data-player]');
    if (!root) return;
    var key = s.id + ':' + t.id;
    var P = {
      root: root, key: key, timeline: buildTimeline(t),
      t: Math.min(FILM_LEN - 1, progress.video[key] || 0),
      playing: false, started: false, rate: 1, vol: 0.8, muted: false,
      lastChapter: -1, lastLine: -1, raf: 0, hideTimer: 0
    };
    playerState = P;
    playerUI(P, true);
    function act(name, el) {
      if (name === 'pp') setPlaying(P, !P.playing);
      else if (name === 'replay') { var o = $('.ended-overlay', root); if (o) o.hidden = true; seekTo(P, 0); setPlaying(P, true); }
      else if (name === 'back10') seekTo(P, P.t - 10);
      else if (name === 'fwd10') seekTo(P, P.t + 10);
      else if (name === 'mute') {
        P.muted = !P.muted;
        $all('[data-vol-icon]', root).forEach(function (x) { x.innerHTML = P.muted ? ICON.mute : ICON.vol; });
        el.setAttribute('aria-label', P.muted ? 'Unmute' : 'Mute');
      } else if (name === 'cc') {
        var on = el.getAttribute('aria-pressed') !== 'true';
        el.setAttribute('aria-pressed', on);
        var cap = $('.caption-pill', root); if (cap) cap.hidden = !on;
      } else if (name === 'transcript') {
        var card = $('.transcript-card'); if (card) card.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
      } else if (name === 'full') {
        try {
          if (document.fullscreenElement) document.exitFullscreen();
          else if (root.requestFullscreen) root.requestFullscreen();
        } catch (e) {}
      } else if (name === 'mini-close') {
        var mr = $('#miniplayerRoot'); if (mr) { mr.innerHTML = ''; delete mr.dataset.on; }
        setPlaying(P, false);
      }
    }
    root.addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-act]');
      var poster = ev.target.closest('[data-poster]');
      if (poster) { setPlaying(P, true); return; }
      if (!btn) return;
      act(btn.getAttribute('data-act'), btn);
    });
    $('#miniplayerRoot') && $('#miniplayerRoot').addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-act]'); if (!btn) return;
      act(btn.getAttribute('data-act'), btn);
    });
    var seek = $('.seek', root);
    var scrubbing = false;
    function seekFromEvent(ev) {
      var bar = $('.seek-track', seek); if (!bar) return;
      var r = bar.getBoundingClientRect();
      var ratio = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
      seekTo(P, ratio * FILM_LEN);
    }
    if (seek) {
      seek.addEventListener('pointerdown', function (ev) { scrubbing = true; seek.setPointerCapture(ev.pointerId); seekFromEvent(ev); });
      seek.addEventListener('pointermove', function (ev) { if (scrubbing) seekFromEvent(ev); });
      seek.addEventListener('pointerup', function () { scrubbing = false; });
    }
    var speed = $('[data-speed]', root);
    if (speed) speed.addEventListener('change', function () { P.rate = parseFloat(speed.value) || 1; });
    var vol = $('[data-vol]', root);
    if (vol) vol.addEventListener('input', function () {
      P.vol = parseInt(vol.value, 10) / 100;
      if (P.vol > 0 && P.muted) P.muted = false;
      tickSound(P);
    });
    root.addEventListener('mousemove', function () {
      root.classList.remove('chrome-hidden');
      clearTimeout(P.hideTimer);
      if (P.playing) P.hideTimer = setTimeout(function () { root.classList.add('chrome-hidden'); }, 2600);
    });
    root.addEventListener('keydown', function (ev) {
      var tag = (ev.target.tagName || '').toLowerCase();
      if (tag === 'select' || tag === 'input' || tag === 'textarea' || tag === 'button') return;
      var k = ev.key;
      if (k === ' ' || k === 'k') { ev.preventDefault(); setPlaying(P, !P.playing); }
      else if (k === 'ArrowRight') { ev.preventDefault(); seekTo(P, P.t + (ev.shiftKey ? 10 : 5)); }
      else if (k === 'ArrowLeft') { ev.preventDefault(); seekTo(P, P.t - (ev.shiftKey ? 10 : 5)); }
      else if (k === 'Home') { ev.preventDefault(); seekTo(P, 0); }
      else if (k === 'End') { ev.preventDefault(); seekTo(P, FILM_LEN - 1); }
      else if (k === 'm' || k === 'M') { var mb = $('[data-act="mute"]', root); if (mb) mb.click(); }
      else if (k === 'c' || k === 'C') { var cb = $('[data-act="cc"]', root); if (cb) cb.click(); }
      else if (k === 'f' || k === 'F') { act('full', root); }
    });
    $all('[data-chapter-btn]').forEach(function (b) {
      b.addEventListener('click', function () { seekTo(P, parseFloat(b.getAttribute('data-chapter-btn'))); if (!P.started) { var po = $('.poster', root); if (po) po.hidden = true; P.started = true; } });
    });
    $all('[data-line-btn]').forEach(function (b) {
      b.addEventListener('click', function () {
        var li = parseInt(b.getAttribute('data-line-btn'), 10);
        var line = P.timeline.lines[li];
        if (line) seekTo(P, line.at);
      });
    });
    if (opts && opts.focusPlayer) { setTimeout(function () { root.focus({ preventScroll: false }); }, 60); }
    // Miniplayer when the stage scrolls away while playing
    var stage = $('.stage', root);
    if (stage && 'IntersectionObserver' in window) {
      P.observer = new IntersectionObserver(function (entries) {
        var visible = entries[0].isIntersecting;
        var mr = $('#miniplayerRoot');
        if (!visible && P.t > 2 && P.started && mr && !mr.dataset.on) showMiniplayer(P, s, t);
        if (visible && mr && mr.dataset.on) { mr.innerHTML = ''; delete mr.dataset.on; }
      }, { threshold: 0.25 });
      P.observer.observe(stage);
    }
    P.seekTo = function (time) { seekTo(P, time); };
    P.play = function () { setPlaying(P, true); };
  }

  /* ---------- Real lesson videos (manifest-driven, animated stage is the fallback) ---------- */
  function videoFileFor(t) {
    var e = VIDEO_MANIFEST[t.id];
    if (!e) return null;
    var f = (typeof e === 'string') ? e : (e.file || '');
    if (!f) return null;
    var poster = (typeof e === 'object' && e.poster) || '';
    if (/^https?:/.test(f) || f.indexOf('assets/') === 0) return { src: f, poster: poster };
    return { src: 'assets/videos/' + f, poster: poster };
  }
  function liveVideoFor(t) {
    var e = LIVE_MANIFEST[t.id];
    if (!e || !e.file) return null;
    return { src: e.file, poster: e.poster || '', title: e.title || t.name, durationSec: e.durationSec || 0 };
  }
  function playerVideoHTML(s, t, P) {
    var v = videoFileFor(t);
    var lv = liveVideoFor(t);
    var poster = v.poster ? ' poster="' + esc(v.poster) + '"' : ' poster="assets/promo/poster.jpg"';
    return '<div class="player video-player" data-videoplayer>' +
      '<div class="stage"><video controls playsinline preload="metadata"' + poster + ' src="' + esc(v.src) + '" aria-label="Lesson film for ' + esc(t.name) + ' with commentary"></video></div>' +
      '<div class="video-note">Lesson film with commentary · chapters and transcript stay in sync · your place is saved automatically</div>' +
      '</div>' +
      (lv ? '<div class="live-expl-card" data-live-expl>' +
        '<div class="live-expl-head"><span class="tag alt">Live explanation</span><strong>Watch the numbers happen</strong><span class="muted small">Seeded data, live calculations and graphs that draw themselves.</span></div>' +
        '<button type="button" class="live-expl-thumb" data-live-btn data-live-src="' + esc(lv.src) + '" data-live-poster="' + esc(lv.poster) + '" aria-label="Expand live explanation video for ' + esc(t.name) + '">' +
        (lv.poster ? '<img src="' + esc(lv.poster) + '" alt="">' : '') +
        '<span class="live-expl-play">' + ICON.play + '</span>' +
        '<span class="live-expl-meta"><strong>' + esc(lv.title) + '</strong> · ' + fmtTime(Math.round(lv.durationSec || 0)) + '<span class="small">Tap to expand and watch</span></span></button>' +
        '<div class="live-expl-slot" data-live-slot hidden></div></div>' : '');
  }
  function bindVideoPlayer(s, t, P) {
    var root = $('[data-videoplayer]'); if (!root) return;
    var lbtn = $('[data-live-btn]');
    if (lbtn) lbtn.addEventListener('click', function () {
      var card = lbtn.closest('[data-live-expl]');
      var slot = card ? $('[data-live-slot]', card) : null;
      if (!slot) return;
      slot.hidden = false;
      slot.innerHTML = '<video controls autoplay playsinline src="' + esc(lbtn.getAttribute('data-live-src')) + '"' +
        (lbtn.getAttribute('data-live-poster') ? ' poster="' + esc(lbtn.getAttribute('data-live-poster')) + '"' : '') +
        ' aria-label="Live explanation video for ' + esc(t.name) + '"></video>';
      lbtn.hidden = true;
    });
    var video = $('video', root); if (!video) return;
    var key = s.id + ':' + t.id;
    var saved = (progress.video && progress.video[key]) || 0;
    var lastChapter = -1, lastLine = -1, lastSave = 0;
    function applyResume() {
      if (saved > 5 && video.duration && saved < video.duration - 5) { try { video.currentTime = saved; } catch (e) {} }
    }
    if (video.readyState >= 1) applyResume();
    else video.addEventListener('loadedmetadata', applyResume, { once: true });
    video.addEventListener('timeupdate', function () {
      if (!video.duration) return;
      var mapped = (video.currentTime / video.duration) * FILM_LEN;
      var ci = chapterAt(P, mapped), li = lineAt(P, mapped);
      if (ci !== lastChapter) {
        lastChapter = ci;
        $all('[data-chapter-btn]').forEach(function (b, i) {
          var on = i === ci;
          b.classList.toggle('active', on); b.setAttribute('aria-current', on ? 'true' : 'false');
        });
      }
      if (li !== lastLine) {
        lastLine = li;
        $all('[data-line-btn]').forEach(function (b, i) { b.classList.toggle('active', i === li); });
        var activeLine = $('[data-line-btn="' + li + '"]');
        if (activeLine && !video.paused) activeLine.scrollIntoView({ block: 'nearest' });
      }
      var now = Date.now();
      if (now - lastSave > 4000) {
        lastSave = now;
        progress.video = progress.video || {};
        progress.video[key] = Math.round(video.currentTime);
        saveProgress();
      }
    });
    video.addEventListener('pause', function () {
      progress.video = progress.video || {};
      progress.video[key] = Math.round(video.currentTime || 0);
      saveProgress();
    });
    $all('[data-chapter-btn]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!video.duration) return;
        video.currentTime = (parseFloat(b.getAttribute('data-chapter-btn')) / FILM_LEN) * video.duration;
      });
    });
    $all('[data-line-btn]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!video.duration) return;
        var li = parseInt(b.getAttribute('data-line-btn'), 10);
        var line = P.timeline.lines[li];
        if (line) video.currentTime = (line.at / FILM_LEN) * video.duration;
      });
    });
    var fellBack = false;
    video.addEventListener('error', function () {
      if (fellBack) return;
      fellBack = true;
      var holder = root.parentNode;
      if (!holder) return;
      var tmp = document.createElement('div');
      tmp.innerHTML = playerHTML(s, t, P);
      var animated = tmp.querySelector('[data-player]');
      if (!animated) return;
      var mini = tmp.querySelector('#miniplayerRoot');
      holder.replaceChild(animated, root);
      if (mini && !document.getElementById('miniplayerRoot')) holder.insertBefore(mini, animated);
      bindPlayer(s, t, {});
    }, true);
    playerState = { root: root, key: key, timeline: P.timeline, t: 0, raf: 0, observer: null };
  }

  /* ---------- Render shell ---------- */
  var app = $('#app');
  function setNav(route) {
    $all('.topnav a').forEach(function (a) {
      var key = a.getAttribute('data-nav');
      var on = (route === 'home' && key === 'home') ||
        (route.indexOf('courses') === 0 && key === 'courses') ||
        (route.indexOf('subjects') === 0 && key === 'courses') ||
        (route.indexOf('practice') === 0 && key === 'practice') ||
        (route.indexOf('progress') === 0 && key === 'progress') ||
        (route.indexOf('onboarding') === 0 && key === 'courses');
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }
  function render(html, route) {
    var splash = document.getElementById('splash');
    if (splash && !splash.dataset.done) {
      splash.dataset.done = '1';
      splash.classList.add('hide');
      setTimeout(function () { if (splash.parentNode) splash.parentNode.removeChild(splash); }, reducedMotion() ? 0 : 450);
    }
    cleanupTransient();
    app.innerHTML = html;
    setNav(route || 'home');
    window.scrollTo(0, 0);
    if (window.gsap && !reducedMotion()) {
      gsap.fromTo(app, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.41, ease: 'power2.out', clearProps: 'transform,opacity' });
      var fills = $all('[data-fill]', app);
      if (fills.length) {
        gsap.fromTo(fills, { scaleX: 0 }, {
          scaleX: function (i, el) { return parseFloat(el.getAttribute('data-fill')) || 0; },
          duration: 0.6, ease: 'power2.out', clearProps: 'transform'
        });
      }
    }
    renderAuthArea();
  }

  /* ---------- Views ---------- */
  function subjectMiniRows(sids, sample) {
    return sids.map(function (sid, i) {
      var s = subjectOf(sid); if (!s) return '';
      var pct = sample ? [72, 45, 30, 58][i % 4] : subjectStats(sid).pct;
      return '<div class="mini-row"><span>' + esc(s.name) + '</span><span class="mini-bar' + (i === 2 ? ' amber' : '') + '"><i data-fill="' + (pct / 100) + '" style="--fill:' + (pct / 100) + '"></i></span><span class="mini-pct">' + pct + '%</span></div>';
    }).join('');
  }
  /* ---------- Home goals: countdown, daily goal, streak, pace, question of the day ---------- */
  function homeSubjectIds() {
    var ids = [], seen = {};
    function addId(sid) { if (sid && subjectOf(sid) && !seen[sid]) { seen[sid] = 1; ids.push(sid); } }
    if (user) {
      var taken = user.courseId ? findCourse(user.courseId) : null;
      if (taken) {
        (taken.course.subjects || []).forEach(addId);
        (user.extraSubjects || []).forEach(addId);
      }
    }
    if (!ids.length) Object.keys(DATA.subjects || {}).forEach(addId);
    return ids;
  }
  function homeStreak() {
    var act = (progress && progress.activity) || {};
    var d = new Date();
    if (!((act[todayKey(d)] || 0) >= 1)) d.setDate(d.getDate() - 1);
    var n = 0, guard = 0;
    while (guard++ < 366 && (act[todayKey(d)] || 0) >= 1) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }
  function homeLast7() {
    var act = (progress && progress.activity) || {}, sum = 0;
    for (var i = 0; i < 7; i++) {
      var d = new Date();
      d.setDate(d.getDate() - i);
      sum += act[todayKey(d)] || 0;
    }
    return sum;
  }
  function homeRemaining(ids) {
    var remaining = 0;
    (ids || []).forEach(function (sid) {
      var st = subjectStats(sid);
      remaining += Math.max(0, st.total - st.done);
    });
    return remaining;
  }
  function homeCountdownText() {
    if (!user || !user.examYear) return '';
    var year = parseInt(user.examYear, 10);
    if (!year || isNaN(year)) return '';
    var target = new Date(year, 6, 1);
    var days = Math.ceil((target - new Date()) / 86400000);
    if (days > 30) return 'About ' + days + ' days to exam season (July ' + year + ') — roughly ' + Math.round(days / 7) + ' weeks';
    if (days >= 0) return 'Exam season in ' + days + ' days — final stretch';
    return 'Exam year ' + year + ' has arrived — keep going, every question counts.';
  }
  function homeFmtDate(d) {
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return d.getDate() + ' ' + months[d.getMonth()] + ' ' + d.getFullYear();
  }
  function homePaceText(ids) {
    var remaining = homeRemaining(ids || homeSubjectIds());
    if (remaining <= 0) return '';
    var perDay = homeLast7() / 7;
    if (perDay < 1) return '';
    var daysNeeded = Math.ceil(remaining / perDay);
    if (daysNeeded > 365) return '';
    var finish = new Date();
    finish.setDate(finish.getDate() + daysNeeded);
    return 'At your last-7-days pace (~' + Math.round(perDay) + '/day) you’d finish the rest in about ' + daysNeeded + ' days (around ' + homeFmtDate(finish) + ').';
  }
  function qotdEntry(sid, tid, qi) {
    var s = subjectOf(sid); if (!s) return null;
    var t = null;
    (s.topics || []).forEach(function (x) { if (x.id === tid) t = x; });
    if (!t) return null;
    var idx = parseInt(qi, 10);
    if (isNaN(idx)) return null;
    var q = (t.questions || [])[idx];
    if (!q) return null;
    return { sid: sid, tid: tid, qi: idx, q: q, s: s, t: t };
  }
  function qotdPool() {
    var pool = [];
    homeSubjectIds().forEach(function (sid) {
      var s = subjectOf(sid); if (!s) return;
      (s.topics || []).forEach(function (t) {
        (t.questions || []).forEach(function (q, qi) {
          if (q && q.q && q.options && q.options.length && typeof q.answer === 'number') pool.push({ sid: sid, tid: t.id, qi: qi, q: q, s: s, t: t });
        });
      });
    });
    return pool;
  }
  function qotdInnerHTML(entry, chosen) {
    var q = entry.q, opts = q.options || [], letters = 'ABCDEFGH';
    var answered = chosen != null;
    var html = '<h3>Question of the day</h3>';
    var ctxLine = (entry.s ? entry.s.name : '') + (entry.t ? ' · ' + entry.t.name : '');
    if (ctxLine) html += '<p class="small muted qotd-context">' + esc(ctxLine) + '</p>';
    html += '<p class="qotd-stem">' + esc(q.q || '') + '</p>';
    if (!answered) {
      html += '<div class="qotd-opts" role="group" aria-label="Question of the day options">';
      opts.forEach(function (opt, oi) {
        var letter = letters[oi] || String(oi + 1);
        html += '<button type="button" class="opt qotd-opt" data-qotd-opt="' + oi + '" data-qotd-sid="' + esc(entry.sid) + '" data-qotd-tid="' + esc(entry.tid) + '" data-qotd-qi="' + entry.qi + '" aria-label="Answer ' + letter + ': ' + esc(opt) + '"><span class="letter" aria-hidden="true">' + letter + '</span><span>' + esc(opt) + '</span></button>';
      });
      html += '</div><p class="small muted" style="margin:10px 0 0">One question for today. Pick an answer to check it.</p>';
    } else {
      var right = chosen === q.answer;
      var ansLetter = letters[q.answer] || String(q.answer + 1);
      var ansText = opts[q.answer] || '';
      html += '<div class="qotd-opts">';
      opts.forEach(function (opt, oi) {
        var letter = letters[oi] || String(oi + 1);
        var isCorrect = oi === q.answer, isChosen = oi === chosen;
        var cls = 'opt qotd-opt is-answered' + (isCorrect ? ' correct' : '') + (isChosen ? ' chosen' : '') + (isChosen && !isCorrect ? ' chosen-wrong' : '');
        html += '<div class="' + cls + '"><span class="letter" aria-hidden="true">' + letter + '</span><span>' + esc(opt) + '</span>' +
          (isChosen ? '<span class="tag alt qotd-your-tag">Your answer</span>' : '') +
          (isCorrect ? '<span class="tag ok qotd-right-tag">Correct answer</span>' : '') + '</div>';
      });
      html += '</div>';
      if (right) {
        html += '<div class="feedback ok"><h4>' + ICON.check + 'Correct — nice!</h4>' +
          '<p>Correct answer: <strong>' + ansLetter + '. ' + esc(ansText) + '</strong></p>' +
          (q.explanation ? '<p>' + esc(q.explanation) + '</p>' : '') + '</div>';
      } else {
        html += '<div class="feedback bad"><h4>' + ICON.x + 'Not quite — the correct answer is ' + ansLetter + '. ' + esc(ansText) + '</h4>' +
          '<p>Correct answer: <strong>' + ansLetter + '. ' + esc(ansText) + '</strong></p>' +
          (q.explanation ? '<p>' + esc(q.explanation) + '</p>' : '') + '</div>';
      }
    }
    return html;
  }
  function qotdHTML() {
    try {
      var stored = progress && progress.qotd && progress.qotd.date === todayKey() ? progress.qotd : null;
      if (stored) {
        var storedEntry = qotdEntry(stored.sid, stored.tid, stored.qi);
        if (storedEntry) return '<div class="home-qotd" id="qotdCard">' + qotdInnerHTML(storedEntry, stored.chosen) + '</div>';
      }
      var pool = qotdPool();
      if (!pool.length) return '';
      var seedStr = todayKey() + ':' + ((user && user.id) || 'anon');
      var hash = 0;
      for (var i = 0; i < seedStr.length; i++) hash += seedStr.charCodeAt(i);
      var pick = pool[hash % pool.length];
      return '<div class="home-qotd" id="qotdCard">' + qotdInnerHTML(pick, null) + '</div>';
    } catch (e) { return ''; }
  }
  function homeGoalsInnerHTML() {
    var html = '<h2 class="home-goals-title">Exam countdown and daily goal</h2>';
    var countdown = homeCountdownText();
    if (countdown) html += '<p class="home-countdown"><strong>' + esc(countdown) + '</strong> <span class="small muted">(estimated exam season)</span></p>';
    var act = (progress && progress.activity) || {};
    var todayCount = act[todayKey()] || 0;
    var streak = homeStreak();
    html += '<p class="home-daily-line"><strong>' + todayCount + ' answered today</strong>' +
      (user && user.dailyTarget ? ' <span class="muted">· Goal: ' + esc(user.dailyTarget) + '</span>' : '') +
      (streak >= 1 ? ' <span class="tag alt">' + streak + '-day streak</span>' : '') + '</p>';
    var pace = homePaceText(homeSubjectIds());
    if (pace) html += '<p class="small muted home-pace">' + esc(pace) + '</p>';
    html += qotdHTML();
    return html;
  }
  function homeGoalsHTML() {
    try {
      if (!user) return '';
      return '<section class="card home-goals-card" id="homeGoalsCard" aria-label="Exam countdown and daily goal">' + homeGoalsInnerHTML() + '</section>';
    } catch (e) { return ''; }
  }
  var qotdBound = false;
  function bindQotd() {
    if (qotdBound || !document || !document.addEventListener) return;
    qotdBound = true;
    document.addEventListener('click', function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest('[data-qotd-opt]') : null;
      if (!btn) return;
      var sid = btn.getAttribute('data-qotd-sid'), tid = btn.getAttribute('data-qotd-tid');
      var qi = parseInt(btn.getAttribute('data-qotd-qi'), 10);
      var chosen = parseInt(btn.getAttribute('data-qotd-opt'), 10);
      if (!sid || !tid || isNaN(qi) || isNaN(chosen)) return;
      var entry = qotdEntry(sid, tid, qi);
      if (!entry) return;
      progress.answered = progress.answered || {};
      progress.activity = progress.activity || {};
      progress.answered[sid + ':' + tid + ':' + qi] = chosen;
      progress.attempts = (progress.attempts || 0) + 1;
      if (chosen === entry.q.answer) progress.correct = (progress.correct || 0) + 1;
      var tk = todayKey();
      progress.activity[tk] = (progress.activity[tk] || 0) + 1;
      progress.qotd = { date: tk, sid: sid, tid: tid, qi: qi, chosen: chosen };
      saveProgress();
      var goals = document.getElementById('homeGoalsCard');
      if (goals) { try { goals.innerHTML = homeGoalsInnerHTML(); } catch (e) {} }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindQotd);
  else bindQotd();

  function viewHome() {
    var taken = user && user.courseId ? findCourse(user.courseId) : null;
    var totalQ = totalQuestions();
    var doneQ = 0;
    Object.keys(DATA.subjects).forEach(function (sid) { doneQ += subjectStats(sid).done; });
    var acc = progress.attempts ? Math.round(progress.correct / progress.attempts * 100) : null;
    var html = '';
    if (!user) {
      var se = findCourse('software-engineering');
      html += '<section class="hero"><div class="hero-grid"><div>' +
        '<h1>Learn smarter. Prepare better.</h1>' +
        '<p class="lede">Choose your course, load your exact subjects, then master each topic with lessons, a modern video player, exercises and explained practice.</p>' +
        '<p class="actions"><a class="btn btn-primary" href="#/courses">Choose your course</a><a class="btn btn-ghost" href="#/login">Log in</a></p>' +
        '<p class="small muted" style="margin-top:14px">Made for WAEC, NECO and JAMB-pattern entrance exams. Original questions with explanations, newest year bands first.</p>' +
        '</div><aside class="preview-card" aria-label="Example course preview">' +
        '<h3>' + (se ? esc(se.course.name) : 'Software Engineering') + '</h3>' +
        '<p class="spec-kicker">Your subject combination, with progress as you learn</p>' +
        subjectMiniRows(se ? se.course.subjects : ['english', 'mathematics', 'physics', 'chemistry'], true) +
        '<p class="spark-note">' + ICON.spark + '<span>Example preview. Your real progress starts at zero and grows as you answer.</span></p>' +
        '</aside></div></section>';
      html += '<div class="section-head"><h2>Browse by faculty</h2><a href="#/courses">All courses</a></div><div class="grid">' +
        DATA.faculties.map(function (f) {
          return '<a class="card" href="#/courses"><span class="tag">' + f.courses.length + ' courses</span><h3 style="margin-top:10px">' + esc(f.name) + '</h3><p class="muted">' + esc(f.blurb) + '</p><span class="go">View courses ' + ICON.chev + '</span></a>';
        }).join('') + '</div>';
    } else {
      var cont = null;
      var sugg = taken ? suggestNext() : null;
      if (sugg) {
        var suggSubject = subjectOf(sugg.subjectId);
        if (suggSubject) suggSubject.topics.forEach(function (x) { if (x.id === sugg.topicId) cont = { s: suggSubject, t: x }; });
      }
      html += '<section class="hero"><div class="hero-grid"><div>' +
        '<h1>Welcome back, ' + esc((user.name || 'Student').split(' ')[0]) + '.</h1>' +
        (taken
          ? '<p class="lede">You are preparing for <strong>' + esc(taken.course.name) + '</strong>. ' + esc(courseSubjects(taken.course).map(function (s) { return s.name; }).join(', ')) + '.' + (progress.attempts > 0 ? ' Keep going, you are on track.' : '') + '</p>'
          : '<p class="lede">Pick your course to load your exact subject combination.</p>') +
        '<p class="actions">' +
        (taken
          ? '<a class="btn btn-primary" href="' + (cont ? '#/subjects/' + esc(cont.s.id) + '/topics/' + esc(cont.t.id) : '#/subjects/' + esc(courseSubjects(taken.course)[0].id)) + '">Continue learning</a><a class="btn btn-ghost" href="#/progress">View progress</a>'
          : '<a class="btn btn-primary" href="#/onboarding">Finish your setup</a><a class="btn btn-ghost" href="#/courses">Choose your course</a>') +
        '</p></div>' +
        (cont
          ? '<aside class="preview-card" aria-label="Continue learning"><h3>Continue learning</h3><p class="spec-kicker">' + esc(cont.s.name) + ' lesson, ' + (cont.t.minutes || 20) + ' min</p><p style="font-weight:700;color:var(--ink-green);font-family:var(--font-head);font-size:1.15rem;margin-bottom:12px">' + esc(cont.t.name) + '</p><p class="small muted sugg-reason">' + esc(sugg ? sugg.reason : '') + (topicStatus(cont.s.id, cont.t) === 'inprogress' ? ' About ' + lessonProgressPct(cont.s.id, cont.t) + '% through.' : '') + '</p><p>' + statusTagHTML(cont.s.id, cont.t) + '</p>' + progressBar(topicStats(cont.s.id, cont.t).pct, false, 'Topic progress') + '<p class="actions"><a class="btn btn-primary btn-sm" href="#/subjects/' + cont.s.id + '/topics/' + cont.t.id + '">Open lesson</a></p></aside>'
          : '<aside class="preview-card" aria-label="Your course"><h3>' + (taken ? esc(taken.course.name) : 'No course chosen yet') + '</h3><p class="spec-kicker">' + (taken ? esc(taken.faculty.name) : 'Finish setup to personalise this page') + '</p>' + (taken ? subjectMiniRows(taken.course.subjects, false) : '<p class="muted">Your subjects and progress will appear here.</p>') + '</aside>') +
        '</div></section>';
      html += '<div class="kpis">' +
        '<div class="kpi"><div class="v">' + doneQ + '/' + totalQ + '</div><div class="l">Questions answered</div></div>' +
        '<div class="kpi"><div class="v">' + (acc == null ? '—' : acc + '%') + '</div><div class="l">Accuracy</div></div>' +
        '<div class="kpi"><div class="v">' + Object.keys(progress.completedTopics || {}).length + '</div><div class="l">Topics completed</div></div></div>';
      html += '<div class="notice ok" style="align-items:center;justify-content:space-between;flex-wrap:wrap"><span><strong>Today’s session</strong> — ' + (dueReviews().length ? dueReviews().length + ' revision(s) due for review' : 'nothing due for revision') + ', mixed with your next lesson.</span><a class="btn btn-primary btn-sm" href="#/session">Start session</a></div>';
      html += homeGoalsHTML();
      var readyRows = (taken ? courseSubjects(taken.course) : []).map(function (s) {
        var st = subjectStats(s.id);
        var covR = st.total ? Math.min(100, (st.done / st.total) * 100) : 0;
        var accR = st.att ? (st.corr / st.att) * 100 : 50;
        var cut14 = new Date(Date.now() - 14 * 86400000);
        var recCount = 0;
        Object.keys(progress.activity || {}).forEach(function (d) { if (new Date(d + 'T00:00:00') >= cut14) recCount++; });
        var recR = Math.min(100, (recCount / 14) * 100);
        return { s: s, ready: Math.round(0.5 * accR + 0.35 * covR + 0.15 * recR) };
      }).sort(function (a, b) { return a.ready - b.ready; });
      if (readyRows.length) {
        var weakR = readyRows[0];
        var weakTopicR = (weakR.s.topics || []).filter(function (t) { return topicStatus(weakR.s.id, t) !== 'completed'; })[0] || weakR.s.topics[0];
        html += '<div class="card" style="margin-top:16px"><div class="spec-kicker">Readiness coach</div>' +
          '<p class="small muted">Readiness blends accuracy (50%), syllabus coverage (35%) and recent study days (15%). Weakest right now: <strong>' + esc(weakR.s.name) + '</strong> (' + weakR.ready + '%)' + (weakTopicR ? ' — next: ' + esc(weakTopicR.name) : '') + '.</p>' +
          '<p class="small">' + readyRows.map(function (r) { return esc(r.s.name) + ': <strong>' + r.ready + '%</strong>'; }).join(' · ') + '</p>' +
          '<p class="actions">' + (weakTopicR ? '<a class="btn btn-primary btn-sm" href="#/subjects/' + esc(weakR.s.id) + '/topics/' + esc(weakTopicR.id) + '">Open weak-topic lesson</a>' : '') + '<a class="btn btn-ghost btn-sm" href="#/practice">Today’s practice</a></p></div>';
      }
      if (taken) {
        html += '<div class="section-head"><h2>Your subjects</h2><a href="#/courses/' + esc(taken.course.id) + '">Course details</a></div><div class="grid">' +
          courseSubjects(taken.course).map(function (s) {
            var st = subjectStats(s.id);
            var sc = topicStatusCounts(s.id);
            var mixed = sc.total > 0 && ((sc.completed > 0 ? 1 : 0) + (sc.inprogress > 0 ? 1 : 0) + (sc.notstarted > 0 ? 1 : 0) > 1);
            var statusLine = mixed ? '<p class="small sugg-status-line">' + esc(subjectStatusText(s.id)) + '</p>' : '';
            return '<a class="card" href="#/subjects/' + s.id + '"><h3>' + esc(s.name) + '</h3><p class="muted">' + esc(s.summary) + '</p>' + progressBar(st.pct, false, s.name + ' progress') + '<p class="small muted" style="margin:8px 0 0">' + st.pct + '% completed, ' + st.done + ' of ' + st.total + ' questions answered</p>' + statusLine + '</a>';
          }).join('') + '</div>';
      } else {
        html += notice('warn', 'Choose a course once and SciencePrep loads the exact subjects for it. <a href="#/courses"><strong>Browse courses</strong></a>');
      }
    }
    render(html, 'home');
  }

  function myCourseSubjects() {
    if (!user || !user.courseId) return null;
    var found = findCourse(user.courseId);
    if (!found) return null;
    var ids = [];
    (found.course.subjects || []).forEach(function (sid) { if (subjectOf(sid) && ids.indexOf(sid) === -1) ids.push(sid); });
    (user.extraSubjects || []).forEach(function (sid) { if (subjectOf(sid) && ids.indexOf(sid) === -1) ids.push(sid); });
    return { found: found, ids: ids, courseIds: (found.course.subjects || []).slice() };
  }
  function myCourseSectionHTML() {
    var mc = myCourseSubjects();
    if (!mc) return '';
    var course = mc.found.course, faculty = mc.found.faculty;
    var tot = { done: 0, total: 0, att: 0, corr: 0 };
    var rows = mc.ids.map(function (sid) {
      var s = subjectOf(sid); var st = subjectStats(sid);
      tot.done += st.done; tot.total += st.total; tot.att += st.att; tot.corr += st.corr;
      var isExtra = mc.courseIds.indexOf(sid) === -1;
      return '<div style="display:flex;justify-content:space-between;gap:12px;align-items:center;padding:10px 0;border-bottom:1px dashed var(--line)">' +
        '<span style="min-width:0"><strong>' + esc(s.name) + '</strong> ' + (isExtra ? '<span class="tag alt">Added</span>' : '<span class="tag ok">Course subject</span>') +
        '<br><span class="small muted">' + st.done + '/' + st.total + ' answered · ' + (st.acc == null ? 'no attempts yet' : st.acc + '% accuracy') + ' · ' + st.topicsDone + '/' + st.topicTotal + ' lessons done</span></span>' +
        '<span style="display:flex;gap:8px;align-items:center;flex:none"><span style="width:130px;display:block">' + progressBar(st.pct, false, s.name + ' progress') + '</span>' +
        (isExtra ? '<button type="button" class="btn btn-quiet btn-sm" data-remove-subject="' + esc(sid) + '">Remove</button>' : '') +
        '<a class="btn btn-ghost btn-sm" href="#/subjects/' + esc(sid) + '?course=' + esc(course.id) + '">Open</a></span></div>';
    }).join('');
    var overallPct = tot.total ? Math.round(tot.done / tot.total * 100) : 0;
    var overallAcc = tot.att ? Math.round(tot.corr / tot.att * 100) : null;
    var uni = user.university || 'No university chosen yet';
    var optional = Object.keys(DATA.subjects).filter(function (sid) { return mc.ids.indexOf(sid) === -1; });
    return '<section aria-label="Your selected course"><div class="section-head"><h2>Your course</h2><span class="muted">' + esc(faculty.name) + '</span></div>' +
      '<div class="card" style="margin-bottom:18px">' +
      '<div style="display:flex;justify-content:space-between;gap:14px;flex-wrap:wrap;align-items:flex-start"><div><h3 style="margin:0">' + esc(course.name) + '</h3>' +
      '<p class="muted" style="margin:6px 0 0">' + esc(uni) + (user.examYear ? ' · Exam year ' + esc(user.examYear) : '') + (user.goal ? ' · Goal: ' + esc(user.goal) : '') + '</p></div>' +
      '<div style="min-width:220px;flex:0 1 300px">' + progressBar(overallPct, false, 'Overall course progress') +
      '<p class="small muted" style="margin:6px 0 0">' + overallPct + '% of your course questions answered' + (overallAcc != null ? ' · ' + overallAcc + '% accuracy' : '') + '</p></div></div>' +
      '<div style="margin-top:8px">' + rows + '</div>' +
      '<div id="courseRecs" style="margin-top:14px"></div>' +
      (optional.length ? '<div style="margin-top:12px"><p class="small muted" style="margin:0 0 8px"><strong>Optional extras</strong> — add any other SciencePrep subject to practise alongside your course:</p>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap">' + optional.map(function (sid) {
          return '<button type="button" class="btn btn-ghost btn-sm" data-add-subject="' + esc(sid) + '">+ ' + esc(subjectOf(sid).name) + '</button>';
        }).join('') + '</div></div>' : '') +
      '<div class="actions" style="margin-top:14px;flex-wrap:wrap"><a class="btn btn-primary btn-sm" href="#/settings">Change course or university</a>' +
      '<a class="btn btn-ghost btn-sm" href="#/onboarding">Redo setup</a></div>' +
      '<div class="ai-refine-panel" style="margin:16px 0 0"><div class="ai-refine-head"><div><h3>Ask AI about my course</h3>' +
      '<p class="muted small" style="margin:4px 0 0">Suggestions use your selected course, your university’s entry data, and your progress so far — missing subjects, weak topics and a two-week starter plan.</p></div>' +
      '<button type="button" class="btn btn-ghost btn-sm" id="courseAiBtn">' + ICON.spark + ' Get AI suggestions</button></div>' +
      '<div id="courseAiOut" aria-live="polite"></div></div>' +
      '</div></section>';
  }
  function renderCourseRecs() {
    var box = document.querySelector('#courseRecs');
    if (!box || !user || !user.courseId) return;
    loadUniversities(function (data) {
      if (!box.isConnected) return;
      var mc = myCourseSubjects();
      if (!mc) return;
      var uni = (data || []).filter(function (u) { return u.name === user.university; })[0];
      var entry = uni ? (uni.courses || []).filter(function (c) { return c.courseId === user.courseId; })[0] : null;
      if (!uni || !entry) {
        box.innerHTML = '<p class="small muted">Recommendation check: we have no entry data for this university/course combination yet — use “Change course or university” if that looks wrong.</p>';
        return;
      }
      var nameToId = {};
      Object.keys(DATA.subjects).forEach(function (sid) { nameToId[DATA.subjects[sid].name] = sid; });
      var missing = (entry.utmeSubjects || []).map(function (nm) { return nameToId[nm]; }).filter(function (sid) { return sid && mc.ids.indexOf(sid) === -1; });
      var cut = entry.jambCutoff && entry.jambCutoff.score ? ('JAMB cut-off ' + entry.jambCutoff.score + ' (' + (entry.jambCutoff.year || '') + ')') : 'no verified JAMB cut-off in our data';
      var ju = entry.jupeb && entry.jupeb.minPoints != null ? ('JUPEB min ' + entry.jupeb.minPoints + ' points') : 'no verified JUPEB minimum in our data';
      if (!missing.length) {
        box.innerHTML = '<p class="small" style="margin:0"><strong>Requirements check:</strong> you already cover every UTME subject for ' + esc(entry.universityCourseName || mc.found.course.name) + ' at ' + esc(uni.shortName || uni.name) + ' (' + esc(cut) + ' · ' + esc(ju) + ').</p>';
        return;
      }
      box.innerHTML = '<div class="notice warn" style="margin:0"><span><strong>Recommended to add:</strong> ' + esc(uni.shortName || uni.name) + ' asks for ' + missing.map(function (sid) { return esc(subjectOf(sid).name); }).join(', ') + ' for admission to this course, and ' + cut + ' · ' + ju + '.</span></div>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">' + missing.map(function (sid) {
          return '<button type="button" class="btn btn-primary btn-sm" data-add-subject="' + esc(sid) + '">Add ' + esc(subjectOf(sid).name) + '</button>';
        }).join('') + '</div>';
    });
  }
  function viewCourses() {
    var html = '<h1>Courses</h1><p class="muted" style="max-width:64ch">Science courses for O-Level entrance preparation. Pick a course to see its exact subject combination. English and Mathematics are included for every course.</p>' + myCourseSectionHTML() +
      '<div class="search-box">' + ICON.search.replace('<svg', '<svg width="19" height="19"') +
      '<input id="courseSearch" class="text-input" type="search" placeholder="Search courses, for example software or nursing" aria-label="Search courses"></div>' +
      '<div id="courseEmpty" class="empty-state" hidden>' + ICON.search.replace('<svg', '<svg width="34" height="34"') + '<h3>No courses match your search</h3><p>Try a different word, or clear the search to see every course.</p><button type="button" class="btn btn-ghost btn-sm" id="clearSearchBtn">Clear search</button></div>' +
      '<div id="courseGroups">';
    DATA.faculties.forEach(function (f) {
      html += '<section data-faculty-group><div class="section-head"><h2>' + esc(f.name) + '</h2><span class="muted">' + esc(f.blurb) + '</span></div><div class="grid">';
      f.courses.forEach(function (c) {
        html += '<a class="card course-card" href="#/courses/' + c.id + '" data-search="' + esc((c.name + ' ' + f.name + ' ' + courseSubjects(c).map(function (s) { return s.name; }).join(' ')).toLowerCase()) + '"><h3>' + esc(c.name) + '</h3><p class="muted">' + esc(c.target || '') + '</p><span class="chip-row">' + courseSubjects(c).map(function (s) { return '<span class="chip">' + esc(s.name) + '</span>'; }).join('') + '</span><span class="go">View subjects ' + ICON.chev + '</span></a>';
      });
      html += '</div></section>';
    });
    html += '</div>';
    render(html, 'courses');
    var input = $('#courseSearch');
    function applySearch() {
      var q = input.value.trim().toLowerCase(), any = false;
      $all('.course-card').forEach(function (card) {
        var show = !q || card.getAttribute('data-search').indexOf(q) !== -1;
        card.hidden = !show; if (show) any = true;
      });
      $all('[data-faculty-group]').forEach(function (g) {
        g.hidden = !$all('.course-card:not([hidden])', g).length;
      });
      $('#courseEmpty').hidden = any;
    }
    input.addEventListener('input', applySearch);
    $('#clearSearchBtn').addEventListener('click', function () { input.value = ''; applySearch(); input.focus(); });
    renderCourseRecs();
    function toggleSubject(sid, add) {
      var mc = myCourseSubjects();
      if (!mc) return;
      var extras = (user.extraSubjects || []).slice();
      if (add && mc.courseIds.indexOf(sid) === -1 && extras.indexOf(sid) === -1) extras.push(sid);
      if (!add) extras = extras.filter(function (x) { return x !== sid; });
      apiFetch('/api/me/profile', { method: 'PUT', body: { extraSubjects: extras } }).then(function (r) {
        if (r && r.user) { user = r.user; saveJSON(LS_USER, user); }
        viewCourses();
      }).catch(function () {});
    }
    var mySec = document.querySelector('section[aria-label="Your selected course"]');
    if (mySec) mySec.addEventListener('click', function (ev) {
      var addB = ev.target.closest ? ev.target.closest('[data-add-subject]') : null;
      if (addB) { toggleSubject(addB.getAttribute('data-add-subject'), true); return; }
      var remB = ev.target.closest ? ev.target.closest('[data-remove-subject]') : null;
      if (remB) toggleSubject(remB.getAttribute('data-remove-subject'), false);
    });
    var courseAiBtn = $('#courseAiBtn');
    if (courseAiBtn) courseAiBtn.addEventListener('click', function () {
      var out = $('#courseAiOut');
      var oldHtml = courseAiBtn.innerHTML;
      courseAiBtn.disabled = true;
      courseAiBtn.innerHTML = '<span class="spinner" aria-hidden="true"></span> Thinking…';
      if (out) out.innerHTML = '<p class="small muted" role="status">AI is reviewing your course, university entry data and progress…</p>';
      apiFetch('/api/me/ai/course-advice', { method: 'POST', body: {}, timeout: 150000 }).then(function (r) {
        courseAiBtn.disabled = false;
        courseAiBtn.innerHTML = oldHtml;
        var facts = r.facts || {};
        var factsLine = '<p class="small muted" style="margin:12px 0 0"><strong>Your numbers:</strong> ' +
          (facts.overallPct != null ? facts.overallPct + '% answered' : '') +
          (facts.totalQuestions ? ' (' + (facts.answered || 0) + '/' + facts.totalQuestions + ')' : '') +
          (facts.accuracyPct != null ? ' · ' + facts.accuracyPct + '% accuracy' : '') +
          (r.missingUtmeSubjects && r.missingUtmeSubjects.length ? ' · Missing UTME: ' + r.missingUtmeSubjects.map(function (x) { return esc(x); }).join(', ') : ' · All UTME subjects covered') + '</p>';
        if (out) out.innerHTML = factsLine + '<div class="card" style="margin-top:8px"><div class="les-refine-text small">' + chatTextHTML(r.advice || '') + '</div></div>';
      }).catch(function (err) {
        courseAiBtn.disabled = false;
        courseAiBtn.innerHTML = oldHtml;
        if (out) out.innerHTML = notice('err', 'AI suggestions failed: ' + esc(err.message || 'error'));
      });
    });
  }

  function viewCourse(id) {
    var found = findCourse(id);
    if (!found) { render('<h1>Course not found</h1><p><a href="#/courses">Back to courses</a></p>', 'courses'); return; }
    var c = found.course, f = found.faculty;
    var subs = courseSubjects(c);
    var topicTotal = 0, qTotal = 0;
    subs.forEach(function (s) { topicTotal += s.topics.length; var st = subjectStats(s.id); qTotal += st.total; });
    var isMine = user && user.courseId === c.id;
    var html = crumb([{ label: 'Home', href: '#/' }, { label: 'Courses', href: '#/courses' }, { label: c.name, href: '#/courses/' + c.id }]);
    html += '<h1>' + esc(c.name) + '</h1><p class="muted" style="max-width:70ch">' + esc(c.target || '') + '</p>';
    html += '<div class="detail-layout"><div><div class="section-head" style="margin-top:6px"><h2>Your subject combination</h2><span class="muted">' + esc(subs.length) + ' required subjects</span></div><ol class="steps">';
    subs.forEach(function (s, i) {
      var st = subjectStats(s.id);
      html += '<li><a class="step-item" href="#/subjects/' + s.id + '?course=' + c.id + '">' +
        '<span class="step-node" aria-hidden="true">' + (i + 1) + '</span>' +
        '<span class="grow"><strong>' + esc(s.name) + '</strong><br><span class="muted">' + esc(s.summary) + '</span>' +
        '<span class="small muted" style="display:block;margin-top:4px">' + s.topics.length + ' topics, ' + st.total + ' questions' + (st.done ? ', ' + st.done + ' answered' : '') + '</span></span>' +
        '<span class="chev" aria-hidden="true">' + ICON.chev + '</span></a></li>';
    });
    html += '</ol>';
    if (c.altSubjects && c.altSubjects.length) {
      html += '<div style="margin-top:16px">' + notice('warn', 'Some universities accept <strong>' + c.altSubjects.map(function (sid) { var s = subjectOf(sid); return s ? esc(s.name) : esc(sid); }).join(' or ') + '</strong> in place of a listed science subject. Always confirm in your chosen university brochure.') + '</div>';
    }
    html += '</div>';
    html += '<aside class="rail" aria-label="Course summary"><div class="rail-card">' +
      (isMine ? '<span class="tag ok">' + ICON.check + 'Your selected course</span>' : '<span class="tag">Science course</span>') +
      '<h2 style="margin-top:12px">' + esc(c.name) + '</h2><p class="muted" style="margin-bottom:0">' + esc(f.name) + '</p>' +
      '<div class="rail-sum">' +
      '<div><span class="k">Required subjects</span><span class="val">' + subs.length + '</span></div>' +
      '<div><span class="k">Topics</span><span class="val">' + topicTotal + '</span></div>' +
      '<div><span class="k">Practice questions</span><span class="val">' + qTotal + '</span></div>' +
      '</div><div class="rail-actions">' +
      (isMine
        ? '<a class="btn btn-primary" href="#/practice">Start practising</a><a class="btn btn-ghost" href="#/subjects/' + subs[0].id + '?course=' + c.id + '">Go to first lesson</a>'
        : '<button class="btn btn-primary" type="button" id="pickCourseBtn">Use this course</button><a class="btn btn-ghost" href="#/practice">Preview practice</a>') +
      '</div><p class="small muted" style="margin:14px 0 0">You can change your course anytime in your setup.</p>' +
      '</div></aside></div>';
    html += '<p style="margin-top:18px"><a href="#/courses">Back to all courses</a></p>';
    render(html, 'courses');
    var btn = $('#pickCourseBtn');
    if (btn) btn.addEventListener('click', function () {
      if (!user) { location.hash = '#/login?next=' + encodeURIComponent('#/courses/' + c.id); return; }
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner" aria-hidden="true"></span>Saving…';
      setTimeout(function () {
        user.courseId = c.id; saveJSON(LS_USER, user); profileSync({ courseId: c.id }); viewCourse(c.id);
      }, reducedMotion() ? 0 : 450);
    });
  }

  function viewSubject(id, qs) {
    var s = subjectOf(id);
    if (!s) { render('<h1>Subject not found</h1><p><a href="#/">Home</a></p>', 'home'); return; }
    var courseId = qs.get('course') || (user && user.courseId) || '';
    var st = subjectStats(s.id);
    var html = crumb([{ label: 'Home', href: '#/' }, { label: 'Courses', href: '#/courses' }, { label: s.name, href: '#/subjects/' + s.id }]);
    html += '<h1>' + esc(s.name) + '</h1><p class="muted" style="max-width:72ch">' + esc(s.summary) + '</p>';
    html += '<p style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">' +
      '<span class="tag alt">Priority years: ' + esc(recommendedYears(s).join(', ') || '—') + '</span>' +
      '<span class="tag">' + s.topics.length + ' topics</span><span class="tag">' + st.total + ' questions</span>' +
      (st.topicsDone ? '<span class="tag ok">' + st.topicsDone + ' topics completed</span>' : '') + '</p>';
    html += '<div style="max-width:640px;margin-bottom:6px">' + progressBar(st.pct, false, s.name + ' overall progress') + '</div>' +
      '<p class="small muted">' + st.pct + '% of questions answered. Start with the newest priority band, then work backwards.</p>';
    html += '<div class="seg" role="tablist" aria-label="Subject modes">' +
      '<button type="button" role="tab" aria-selected="true" data-tab="learn">Learn</button>' +
      '<button type="button" role="tab" aria-selected="false" data-tab="videos">Video lessons</button>' +
      '<button type="button" role="tab" aria-selected="false" data-tab="practice">Practice</button>' +
      '<button type="button" role="tab" aria-selected="false" data-tab="mock">Mock exam</button></div>';
    // Learn panel
    html += '<section data-panel="learn"><div class="list">';
    s.topics.forEach(function (t) {
      var ts = topicStats(s.id, t);
      var tStatus = topicStatus(s.id, t);
      var tTag = statusTagHTML(s.id, t);
      html += '<a class="row-item" href="#/subjects/' + s.id + '/topics/' + t.id + (courseId ? '?course=' + courseId : '') + '">' +
        '<span class="grow"><strong>' + esc(t.name) + '</strong><br><span class="muted">Lesson, ' + (t.minutes || 20) + ' min. ' + ts.total + ' questions' + (ts.done ? '. ' + ts.done + ' answered' : '') + (tStatus === 'inprogress' ? '. About ' + lessonProgressPct(s.id, t) + '% through' : '') + '</span>' +
        (ts.total ? progressBar(ts.pct, false, t.name + ' progress') : '') + '</span>' +
        (tTag || '<span class="chev" aria-hidden="true">' + ICON.chev + '</span>') + '</a>';
    });
    html += '</div></section>';
    // Videos panel
    html += '<section data-panel="videos" hidden><div class="grid">';
    s.topics.forEach(function (t) {
      html += '<div class="card"><h3>' + esc(t.name) + '</h3><p class="muted">Lesson film, ' + fmtTime(FILM_LEN) + ', with chapters, captions and a synced transcript.</p>' +
        '<span class="actions" style="margin-top:10px"><a class="btn btn-primary btn-sm" href="#/subjects/' + s.id + '/topics/' + t.id + (courseId ? '?course=' + courseId : '') + '">Watch lesson</a>' +
        (t.videoQuery ? '<a class="btn btn-ghost btn-sm" href="https://www.youtube.com/results?search_query=' + encodeURIComponent(t.videoQuery) + '" target="_blank" rel="noopener">More videos online</a>' : '') + '</span></div>';
    });
    html += '</div></section>';
    // Practice panel
    html += '<section data-panel="practice" hidden><div class="list">';
    s.topics.forEach(function (t) {
      var ts = topicStats(s.id, t);
      html += '<a class="row-item" href="#/subjects/' + s.id + '/topics/' + t.id + (courseId ? '?course=' + courseId : '') + '"><span class="grow"><strong>' + esc(t.name) + '</strong><br><span class="muted">' + ts.total + ' questions with instant feedback' + (ts.done ? '. ' + ts.done + ' answered' : '') + '</span></span>' + statusTagHTML(s.id, t) + '<span class="tag">' + (ts.acc == null ? 'Not started' : ts.acc + '% accuracy') + '</span></a>';
    });
    html += '</div></section>';
    // Mock panel
    html += '<section data-panel="mock" hidden><div class="card" style="max-width:640px"><h3>Timed mock exam</h3><p class="muted">20 questions by default (1 minute each) from ' + s.topics.length + ' topics, with a countdown timer, question navigator and flagging. Choose a different size or time per question on the <a href="#/practice">Practice tab</a>. Your answers are marked at the end with explanations.</p><p class="actions"><a class="btn btn-primary" href="#/subjects/' + s.id + '/mock?count=20&spq=60">Start 20-question mock</a></p></div></section>';
    render(html, 'courses');
    $all('[data-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        $all('[data-tab]').forEach(function (b) { b.setAttribute('aria-selected', b === btn ? 'true' : 'false'); });
        $all('[data-panel]').forEach(function (p) { p.hidden = p.getAttribute('data-panel') !== btn.getAttribute('data-tab'); });
      });
    });
  }

  function feedbackHTML(q, picked) {
    var right = picked === q.answer;
    return '<div class="feedback ' + (right ? 'ok' : 'bad') + '"><h4>' + (right ? ICON.check + 'Correct' : ICON.x + 'Not quite') + '</h4>' +
      '<p>Correct answer: <strong>' + 'ABCD'[q.answer] + '. ' + esc(q.options[q.answer]) + '</strong></p>' +
      '<p>' + esc(q.explanation || '') + '</p>' +
      '<p class="src">Source: ' + esc(q.source || 'original study material') + '</p>' +
      '<p class="src">Priority band: ' + esc(q.yearTag || '—') + '. Difficulty: ' + esc(q.difficulty || '—') + '</p></div>';
  }
  function downloadNotes(s, t) {
    var text = s.name + ' — ' + t.name + '\nLesson (' + (t.minutes || 20) + ' min)\n\n' + (t.lesson || '') + '\n';
    if (t.exercises) {
      text += '\nTry it yourself\n';
      t.exercises.forEach(function (ex, i) { text += '\n' + (i + 1) + '. ' + ex.prompt + '\nSuggested answer: ' + ex.answer + '\n'; });
    }
    var blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'scienceprep-' + t.id + '-notes.txt';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }

  function viewTopic(subjectId, topicId, qs) {
    var s = subjectOf(subjectId);
    if (!s) { render('<h1>Subject not found</h1>', 'home'); return; }
    var t = null;
    s.topics.forEach(function (x) { if (x.id === topicId) t = x; });
    if (!t) { render('<h1>Topic not found</h1><p><a href="#/subjects/' + s.id + '">Back to ' + esc(s.name) + '</a></p>', 'courses'); return; }
    var courseId = qs.get('course') || '';
    var key = s.id + ':' + t.id;
    var timeline = buildTimeline(t);
    var P = { key: key, timeline: timeline };
    var doneTopic = progress.completedTopics && progress.completedTopics[t.id];
    var tStatus = topicStatus(s.id, t);
    var idx = s.topics.indexOf(t);
    var nextTopic = s.topics[idx + 1] || null;
    var html = crumb([{ label: 'Home', href: '#/' }, { label: s.name, href: '#/subjects/' + s.id + (courseId ? '?course=' + courseId : '') }, { label: t.name, href: '#' }]);
    html += '<p style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">' +
      '<span class="tag">Lesson, ' + (t.minutes || 20) + ' min</span>' +
      '<span class="tag alt">Lesson film ' + fmtTime(FILM_LEN) + '</span>' +
      statusTagHTML(s.id, t) +
      (tStatus === 'inprogress' ? '<span class="small muted">About ' + lessonProgressPct(s.id, t) + '% through</span>' : '') + '</p>';
    html += '<h1>' + esc(t.name) + '</h1>';
    html += (videoFileFor(t) ? playerVideoHTML(s, t, P) : playerHTML(s, t, P));
    html += '<div class="lesson-layout"><div class="lesson-main">';
    var sents = lessonSentences(t.lesson);
    html += '<section class="lesson-copy" aria-label="Lesson notes"><h2>Key ideas</h2>';
    for (var i = 0; i < sents.length; i += 2) html += '<p>' + esc(sents.slice(i, i + 2).join(' ')) + '</p>';
    html += '</section>';
    if (t.exercises && t.exercises.length) {
      html += '<section style="margin-top:22px"><h2>Try it yourself</h2><p class="muted">Work each one out first, then open the suggested answer to compare your steps.</p><div class="list">';
      t.exercises.forEach(function (ex, ei) {
        var wkey = key + ':ex' + ei;
        html += '<div class="card"><p><strong>Exercise ' + (ei + 1) + '.</strong> ' + esc(ex.prompt) + '</p>' +
          '<label class="flabel" for="work-' + ei + '">Your working</label>' +
          '<textarea class="text-input" id="work-' + ei + '" rows="3" data-work="' + esc(wkey) + '" placeholder="Show your steps here. It is saved on this device.">' + esc(progress.work[wkey] || '') + '</textarea>' +
          '<details class="answer-box"><summary>Show suggested answer</summary><p>' + esc(ex.answer) + '</p></details></div>';
      });
      html += '</div><p class="small muted" style="margin-top:10px">AI marking connects when the backend is ready. Until then, compare your working with the suggested answer step by step.</p></section>';
    }
    var lsmart = lessonSmartTimer(s, t);
    html += '<section style="margin-top:26px" id="practiceSection"><div class="section-head" style="margin-top:0"><h2>Practise this topic</h2><span class="muted">' + (t.questions || []).length + ' questions, instant feedback in Study mode</span></div>' +
      '<div class="ltest-seg" role="tablist" aria-label="Practice mode">' +
      '<button type="button" role="tab" id="ltestTabStudy" class="ltest-seg-btn is-active" data-ltest-tab="study" aria-selected="true" aria-controls="ltestStudyPanel">Study mode</button>' +
      '<button type="button" role="tab" id="ltestTabMock" class="ltest-seg-btn" data-ltest-tab="mock" aria-selected="false" aria-controls="ltestMockPanel">Mock mode</button>' +
      '</div>' +
      '<div id="ltestMockPanel" class="ltest-mockpanel" role="tabpanel" aria-labelledby="ltestTabMock" hidden>' +
      '<p class="muted">A timed test using only the ' + (t.questions || []).length + ' questions in this topic. Answers are marked at the end with explanations, and your result counts towards your progress just like Study mode.</p>' +
      '<fieldset class="ltest-timers"><legend>Choose your time</legend><div class="ltest-chips">' +
      '<label class="ltest-chip"><input type="radio" name="ltestTimer" value="smart" checked data-ltest-smart><span>Smart Timer · ' + lsmart.minutes + ' min</span></label>' +
      [5, 10, 15, 25, 40, 60].map(function (min) { return '<label class="ltest-chip"><input type="radio" name="ltestTimer" value="' + min + '"><span>' + min + ' min</span></label>'; }).join('') +
      '</div></fieldset>' +
      '<p class="ltest-smart-reason" id="ltestSmartReason" data-ltest-smart-reason>' + esc(lsmart.reason) + '</p>' +
      '<p class="small muted">Smart Timer is an adaptive suggestion worked out from your past answers — not AI magic. Pick a preset above if you prefer a fixed time.</p>' +
      '<p class="actions"><a class="btn btn-primary" id="ltestStartBtn" href="#/subjects/' + s.id + '/topics/' + t.id + '/test?mode=mock&minutes=' + lsmart.minutes + '">Start mock test</a></p>' +
      '</div>' +
      '<div id="ltestStudyPanel" role="tabpanel" aria-labelledby="ltestTabStudy">';
    (t.questions || []).forEach(function (q, qi) {
      var qkey = s.id + ':' + t.id + ':' + qi;
      var picked = progress.answered[qkey];
      var already = picked != null;
      html += '<fieldset class="opt-set" data-qkey="' + esc(qkey) + '"><legend>Question ' + (qi + 1) +
        ' <span class="tag alt" style="margin-inline-start:6px">' + esc(q.yearTag || '') + '</span>' +
        ' <span class="tag" style="margin-inline-start:6px">' + esc(q.difficulty || '') + '</span></legend>';
      html += '<p class="qstem">' + esc(q.q) + '</p>';
      q.options.forEach(function (opt, oi) {
        var checked = already && picked === oi;
        html += '<label class="opt"><input type="radio" name="q-' + esc(qkey) + '" value="' + oi + '"' + (checked ? ' checked' : '') + (already ? ' disabled' : '') + '><span class="letter" aria-hidden="true">' + 'ABCD'[oi] + '</span><span>' + esc(opt) + '</span></label>';
      });
      html += '<div class="feedback-slot" aria-live="polite">' + (already ? feedbackHTML(q, picked) : '') + '</div>';
      html += '<div class="actions"><button class="btn btn-primary btn-sm check-btn' + (already ? ' is-morphed' : '') + '" type="button" data-check="' + esc(qkey) + '" data-idx="' + qi + '"' + (already ? ' disabled' : '') + '>' + (already ? ICON.check + ' Answer checked' : 'Check answer') + '</button></div>';
      html += '</fieldset>';
    });
    html += '</div></section>';
    html += '<div class="actions" style="margin-top:20px"><button class="btn btn-ghost" type="button" id="markDoneBtn">' + (doneTopic ? ICON.check + ' Topic completed' : 'Mark topic complete') + '</button>' +
      '<a class="btn btn-ghost" href="#/chat?subject=' + s.id + '&topic=' + t.id + '">' + ICON.chat + ' Still stuck? Chat / Ask AI</a>' +
      (nextTopic ? '<a class="btn btn-ghost" href="#/subjects/' + s.id + '/topics/' + nextTopic.id + (courseId ? '?course=' + courseId : '') + '">Next topic: ' + esc(nextTopic.name) + '</a>' : '') +
      '<a class="btn btn-primary" href="#/subjects/' + s.id + (courseId ? '?course=' + courseId : '') + '">Back to ' + esc(s.name) + '</a></div>';
    html += '</div>';
    // Side rail: chapters / transcript / resources
    html += '<aside class="side-stack" aria-label="Lesson tools">';
    html += '<div class="side-card"><h3>Chapters</h3><div>' +
      timeline.chapters.map(function (c) {
        return '<button type="button" class="chapter-btn" data-chapter-btn="' + c.at + '"><span class="cdot" aria-hidden="true"></span><span>' + esc(c.title) + '</span><span class="ct">' + fmtTime(c.at) + '</span></button>';
      }).join('') + '</div></div>';
    html += '<div class="side-card transcript-card"><h3>Transcript</h3><p class="small muted">Tap any line to jump there. The speaking line stays highlighted.</p><div class="transcript">' +
      timeline.lines.map(function (l, li) {
        return '<button type="button" class="tline" data-line-btn="' + li + '" data-line-at="' + l.at + '"><span class="tt">' + fmtTime(l.at) + '</span><span>' + esc(l.text) + '</span></button>';
      }).join('') + '</div></div>';
    var pics = PIC_MANIFEST[t.id] || [];
    if (pics.length) {
      html += '<div class="side-card"><h3>Pictures for this lesson</h3>' + pics.map(function (p) {
        return '<figure class="lesson-pic"><img src="' + esc(p.file) + '" alt="' + esc(p.caption || '') + '" loading="lazy"><figcaption><strong>' + esc(p.caption || '') + '</strong><br><span class="muted small">' + esc(p.credit || '') + ' · ' + esc(p.license || '') + ' · <a href="' + esc(p.pageUrl || '#') + '" target="_blank" rel="noopener">Source</a></span></figcaption></figure>';
      }).join('') + '</div>';
    }
    html += '<div class="side-card"><h3>Lesson resources</h3><div class="rail-actions">' +
      '<button type="button" class="btn btn-ghost btn-sm btn-block" id="downloadNotesBtn">' + ICON.download + 'Download lesson notes</button>' +
      '<button type="button" class="btn btn-ghost btn-sm btn-block" id="copyLinkBtn">' + ICON.link + '<span data-copy-label>Copy lesson link</span></button>' +
      (t.videoQuery ? '<a class="btn btn-ghost btn-sm btn-block" href="https://www.youtube.com/results?search_query=' + encodeURIComponent(t.videoQuery) + '" target="_blank" rel="noopener">More videos online</a>' : '') +
      '</div><p class="small muted" style="margin:12px 0 0">The animated lesson film above stands in for uploaded videos. Full videos, downloads and offline mode arrive with the backend.</p></div>';
    html += '</aside></div>';
    render(html, 'courses');
    fillLessonSuggestion();
    if (videoFileFor(t)) bindVideoPlayer(s, t, P);
    else bindPlayer(s, t, { focusPlayer: qs.get('watch') === '1' });
    // Per-lesson mode picker: Study (inline practice above) vs Mock (timed test route).
    var lStudyPanel = $('#ltestStudyPanel'), lMockPanel = $('#ltestMockPanel');
    function ltestSetMode(mode) {
      var mockOn = mode === 'mock';
      if (lMockPanel) lMockPanel.hidden = !mockOn;
      if (lStudyPanel) lStudyPanel.hidden = mockOn;
      $all('[data-ltest-tab]').forEach(function (b) {
        var on = b.getAttribute('data-ltest-tab') === mode;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
    }
    $all('[data-ltest-tab]').forEach(function (b) {
      b.addEventListener('click', function () { ltestSetMode(b.getAttribute('data-ltest-tab')); });
    });
    var lStart = $('#ltestStartBtn');
    function ltestSyncStart() {
      var sel = $('input[name="ltestTimer"]:checked');
      if (!lStart || !sel) return;
      var mins = sel.value === 'smart' ? lsmart.minutes : sel.value;
      lStart.href = '#/subjects/' + s.id + '/topics/' + t.id + '/test?mode=mock&minutes=' + mins;
    }
    $all('input[name="ltestTimer"]').forEach(function (r) { r.addEventListener('change', ltestSyncStart); });
    ltestSyncStart();
    $all('[data-check]', app).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var qkey = btn.getAttribute('data-check');
        var qi = parseInt(btn.getAttribute('data-idx'), 10);
        var question = t.questions[qi];
        var chosen = app.querySelector('input[name="q-' + CSS.escape(qkey) + '"]:checked');
        var slot = btn.closest('fieldset').querySelector('.feedback-slot');
        if (!chosen) { slot.innerHTML = '<div class="notice err" role="alert">' + ICON.alert + '<span>Pick an option first, then check.</span></div>'; return; }
        var ci = parseInt(chosen.value, 10);
        progress.answered[qkey] = ci;
        progress.attempts += 1;
        if (ci === question.answer) progress.correct += 1;
        recordReview(qkey, ci === question.answer);
        var tk = todayKey();
        progress.activity[tk] = (progress.activity[tk] || 0) + 1;
        saveProgress();
        slot.innerHTML = feedbackHTML(question, ci);
        btn.disabled = true;
        btn.classList.add('is-morphed');
        btn.innerHTML = ICON.check + ' Answer checked';
        $all('input[name="q-' + qkey + '"]', btn.closest('fieldset')).forEach(function (r) { r.disabled = true; });
        if (window.gsap && !reducedMotion()) gsap.from(slot.firstElementChild, { opacity: 0, y: 8, duration: 0.41, ease: 'power2.out', clearProps: 'transform,opacity' });
      });
    });
    $all('fieldset.opt-set', app).forEach(function (fs, qi2) {
      var q2 = (t.questions || [])[qi2];
      if (!q2 || !q2.id) return;
      var act = $('.actions', fs);
      if (!act || act.querySelector('[data-report-q]')) return;
      var rb = document.createElement('button');
      rb.type = 'button'; rb.className = 'btn btn-quiet btn-sm'; rb.textContent = 'Report';
      rb.setAttribute('data-report-q', q2.id);
      rb.setAttribute('data-report-label', t.name + ' — ' + q2.q.slice(0, 80));
      act.appendChild(rb);
      var xa = document.createElement('a');
      xa.className = 'btn btn-quiet btn-sm';
      xa.href = '#/chat?subject=' + s.id + '&topic=' + t.id + '&q=' + encodeURIComponent(q2.id);
      xa.textContent = 'Explain with AI';
      xa.setAttribute('aria-label', 'Ask AI to explain this exercise with a different example');
      act.appendChild(xa);
    });
    var md = $('#markDoneBtn');
    if (md) md.addEventListener('click', function () {
      progress.completedTopics = progress.completedTopics || {};
      progress.completedTopics[t.id] = true;
      saveProgress();
      md.innerHTML = ICON.check + ' Topic completed';
      md.classList.add('is-morphed');
    });
    $all('[data-work]').forEach(function (ta) {
      ta.addEventListener('input', function () {
        progress.work[ta.getAttribute('data-work')] = ta.value;
        saveProgress();
      });
    });
    var dl = $('#downloadNotesBtn');
    if (dl) dl.addEventListener('click', function () { downloadNotes(s, t); });
    var cp = $('#copyLinkBtn');
    if (cp) cp.addEventListener('click', function () {
      var label = $('[data-copy-label]', cp);
      function done() {
        if (!label) return;
        var old = label.textContent;
        label.textContent = 'Link copied';
        cp.classList.add('is-morphed');
        setTimeout(function () { label.textContent = old; cp.classList.remove('is-morphed'); }, 2000);
      }
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(location.href).then(done, done);
      else done();
    });
  }

  function viewPractice() {
    var html = '<h1>Practice</h1><p class="muted" style="max-width:70ch">Pick a subject, choose <strong>Study</strong> (instant feedback) or <strong>Mock</strong> (timed exam), choose how many questions — then start. Or browse a subject below.</p>';
    var subjOpts = Object.keys(DATA.subjects).map(function (sid) { return '<option value="' + esc(sid) + '">' + esc(DATA.subjects[sid].name) + '</option>'; }).join('');
    html += '<div class="card" style="margin-bottom:16px"><h3>Quick start</h3>' +
      '<div class="field"><label class="flabel" for="pqSubject">Subject</label><select class="text-input" id="pqSubject">' + subjOpts + '</select></div>' +
      '<div class="field"><label class="flabel" for="pqTopic">Topic (optional)</label><select class="text-input" id="pqTopic"><option value="">All topics</option></select></div>' +
      '<div class="field"><label class="flabel" for="pqMode">Mode</label><select class="text-input" id="pqMode"><option value="study">Study — instant feedback</option><option value="mock">Mock — timed exam</option></select></div>' +
      '<div class="field"><label class="flabel" for="pqCount">How many questions?</label><select class="text-input" id="pqCount"><option value="10">10</option><option value="20" selected>20</option><option value="30">30</option><option value="50">50</option><option value="100">100</option></select></div>' +
      '<div class="field" id="pqSpqWrap" hidden><label class="flabel" for="pqSpq">Time per question (mock)</label><select class="text-input" id="pqSpq"><option value="30">30 sec</option><option value="60" selected>1 min</option><option value="90">1.5 min</option><option value="120">2 min</option></select></div>' +
      '<p class="actions"><button type="button" class="btn btn-primary" id="pqStart">Start</button></p>' +
      '<p class="small muted">Study practises one topic at a time (choose a topic, or the first topic is used). Mock runs a whole subject — or one topic — against the clock with a navigator.</p></div>';
    html += '<div class="list">';
    Object.keys(DATA.subjects).forEach(function (sid) {
      var s = DATA.subjects[sid], st = subjectStats(sid);
      var sStatus = subjectStatusText(sid);
      var pCounts = topicStatusCounts(sid);
      var pStatus = (pCounts.completed || pCounts.inprogress) ? '<span class="small sugg-status-line">' + esc(sStatus) + '</span>' : '';
      html += '<a class="row-item" href="#/subjects/' + sid + '"><span class="grow"><strong>' + esc(s.name) + '</strong><br><span class="muted">' + s.topics.length + ' topics, ' + st.total + ' questions' + (st.done ? ', ' + st.done + ' answered' : '') + '</span>' + (pStatus ? '<br>' + pStatus : '') + progressBar(st.pct, false, s.name + ' practice progress') + '</span><span class="muted mono">' + st.pct + '%</span></a>';
    });
    html += '</div>';
    render(html, 'practice');
    var pqS = $('#pqSubject'), pqT = $('#pqTopic'), pqM = $('#pqMode'), pqC = $('#pqCount'), pqSpq = $('#pqSpq'), pqWrap = $('#pqSpqWrap'), pqBtn = $('#pqStart');
    function fillPqTopics() {
      var subj = pqS && DATA.subjects[pqS.value];
      if (pqT && subj) pqT.innerHTML = '<option value="">All topics</option>' + subj.topics.map(function (t) { return '<option value="' + esc(t.id) + '">' + esc(t.name) + '</option>'; }).join('');
    }
    if (pqS && pqT) { fillPqTopics(); pqS.addEventListener('change', fillPqTopics); }
    if (pqM && pqWrap) pqM.addEventListener('change', function () { pqWrap.hidden = pqM.value !== 'mock'; });
    if (pqBtn) pqBtn.addEventListener('click', function () {
      var sid = pqS.value, tid = pqT.value, mode = pqM.value, count = pqC.value;
      if (mode === 'mock') {
        if (tid) {
          var mins = Math.max(1, Math.round(count * (parseInt(pqSpq.value, 10) || 60) / 60));
          location.hash = '#/subjects/' + sid + '/topics/' + tid + '/test?mode=mock&minutes=' + mins;
        } else {
          location.hash = '#/subjects/' + sid + '/mock?count=' + count + '&spq=' + pqSpq.value;
        }
      } else {
        var firstTid = tid || (DATA.subjects[sid] && DATA.subjects[sid].topics[0] && DATA.subjects[sid].topics[0].id);
        if (firstTid) location.hash = '#/subjects/' + sid + '/topics/' + firstTid + '/test?mode=study';
      }
    });
  }

  function viewProgress() {
    var doneQ = 0, totQ = totalQuestions();
    Object.keys(DATA.subjects).forEach(function (sid) { doneQ += subjectStats(sid).done; });
    var overall = progressPct(doneQ, totQ);
    var acc = progress.attempts ? Math.round(progress.correct / progress.attempts * 100) : null;
    var R = 52, CIRC = 2 * Math.PI * R;
    var off = CIRC * (1 - overall / 100);
    var html = '<h1>Progress</h1><p class="muted" style="max-width:70ch">Your answers, accuracy and topic completions across every subject. Weak topics are called out so practice time goes where it counts.</p>';
    html += '<div class="dash-grid">' +
      '<div class="donut-card"><div class="donut-wrap">' +
      '<svg class="donut" width="130" height="130" viewBox="0 0 130 130" role="img" aria-label="' + overall + ' percent of questions answered">' +
      '<circle class="track" cx="65" cy="65" r="' + R + '" fill="none" stroke-width="13"/>' +
      '<circle class="val" cx="65" cy="65" r="' + R + '" fill="none" stroke-width="13" stroke-linecap="round" stroke-dasharray="' + CIRC.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '"/></svg>' +
      '<div class="donut-num">' + overall + '%</div>' +
      '<p class="small muted" style="margin:0">of ' + totQ + ' questions answered</p>' +
      '</div></div>' +
      '<div class="chart-card"><h3 style="margin-bottom:2px">Answers per day</h3><p class="small muted" style="margin:0">' + (apiMode && apiToken() ? 'Last 7 days, synced to your account' : 'Last 7 days, from this device') + '</p><div class="bars7" role="img" aria-label="Questions answered per day for the last 7 days">';
    var days = [], maxA = 1;
    for (var d = 6; d >= 0; d--) {
      var dt = new Date(); dt.setDate(dt.getDate() - d);
      var n = progress.activity[todayKey(dt)] || 0;
      if (n > maxA) maxA = n;
      days.push({ dt: dt, n: n, today: d === 0 });
    }
    days.forEach(function (d) {
      var h = Math.max(4, Math.round(d.n / maxA * 100));
      html += '<div class="bar7' + (d.today ? ' today' : '') + '"><span class="small mono" style="color:var(--muted)">' + (d.n || '') + '</span><div class="col" style="height:' + h + '%"></div><span class="dl">' + 'SMTWTFS'[d.dt.getDay()] + d.dt.getDate() + '</span></div>';
    });
    html += '</div></div></div>';
    html += '<div class="kpis">' +
      '<div class="kpi"><div class="v">' + doneQ + '/' + totQ + '</div><div class="l">Questions answered</div></div>' +
      '<div class="kpi"><div class="v">' + (acc == null ? '—' : acc + '%') + '</div><div class="l">Accuracy</div></div>' +
      '<div class="kpi"><div class="v">' + Object.keys(progress.completedTopics || {}).length + '</div><div class="l">Topics completed</div></div></div>';
    html += '<div class="section-head"><h2>By subject</h2></div>' +
      '<table class="subject-table"><thead><tr><th scope="col">Subject</th><th scope="col">Progress</th><th scope="col">Accuracy</th><th scope="col">Questions</th></tr></thead><tbody>';
    Object.keys(DATA.subjects).forEach(function (sid) {
      var s = DATA.subjects[sid], st = subjectStats(sid);
      html += '<tr><td><a href="#/subjects/' + sid + '" style="font-weight:700">' + esc(s.name) + '</a></td>' +
        '<td><div style="display:flex;align-items:center;gap:10px"><span style="flex:1;min-width:90px">' + progressBar(st.pct, false, s.name + ' progress') + '</span><span class="mono small">' + st.pct + '%</span></div></td>' +
        '<td>' + (st.acc == null ? 'No attempts yet' : st.acc + '%') + '</td>' +
        '<td class="mono small">' + st.done + '/' + st.total + '</td></tr>';
    });
    html += '</tbody></table>';
    // Weak topics
    var weak = [];
    Object.keys(DATA.subjects).forEach(function (sid) {
      subjectOf(sid).topics.forEach(function (t) {
        var ts = topicStats(sid, t);
        if (!progress.completedTopics[t.id] && (ts.pct < 100)) {
          weak.push({ sid: sid, s: subjectOf(sid), t: t, ts: ts, score: ts.acc == null ? 50 : ts.acc });
        }
      });
    });
    weak.sort(function (a, b) { return a.score - b.score; });
    if (progress.attempts === 0) {
      html += '<div style="margin-top:22px"><div class="empty-state">' + ICON.spark.replace('<svg', '<svg width="36" height="36"') +
        '<h3>No answers yet</h3><p>Answer your first practice question and this page starts filling in: accuracy, daily activity and weak topics.</p>' +
        '<p class="actions" style="justify-content:center"><a class="btn btn-primary" href="#/courses">Choose your course</a><a class="btn btn-ghost" href="#/practice">Browse practice</a></p></div></div>';
    } else if (weak.length) {
      var suggP = suggestNext();
      var ctaHref = suggP ? '#/subjects/' + suggP.subjectId + '/topics/' + suggP.topicId : '#/subjects/' + weak[0].sid + '/topics/' + weak[0].t.id;
      var ctaText = suggP ? suggP.reason : 'Practice weakest topic';
      html += '<div class="section-head"><h2>Needs work next</h2><a href="' + esc(ctaHref) + '">' + esc(ctaText) + '</a></div><p class="small muted sugg-reason" style="margin-top:-6px">' + (suggP ? esc(suggP.topicName) + ' in ' + esc(suggP.subjectName) : 'Practice weakest topic') + '</p><div class="list">' +
        weak.slice(0, 4).map(function (w) {
          return '<a class="row-item" href="#/subjects/' + w.sid + '/topics/' + w.t.id + '"><span class="grow"><strong>' + esc(w.t.name) + '</strong><br><span class="muted">' + esc(w.s.name) + '. ' + w.ts.done + ' of ' + w.ts.total + ' answered' + (w.ts.acc == null ? '. Not started yet' : '. Accuracy ' + w.ts.acc + '%') + '</span></span><span class="tag warn">Practice next</span></a>';
        }).join('') + '</div>';
    } else {
      html += '<div style="margin-top:22px">' + notice('ok', 'Every topic is complete. Excellent work — try a timed mock next.') + '</div>';
    }
    html += '<p class="muted small" style="margin-top:18px">' + (apiMode && apiToken() ? 'Progress syncs to your SciencePrep account and follows you between devices.' : 'Progress is stored on this device for now. When the backend connects, it will sync to your account.') + '</p>';
    render(html, 'progress');
  }

  /* ---------- Mock exam ---------- */
  function viewMock(subjectId, qs) {
    var asgId = (qs && qs.get) ? qs.get('asg') : '';
    var s = subjectOf(subjectId);
    if (!s) { render('<h1>Subject not found</h1>', 'home'); return; }
    var items = [];
    s.topics.forEach(function (t) {
      (t.questions || []).forEach(function (q, qi) { items.push({ t: t, q: q, qi: qi }); });
    });
    if (!items.length) { render('<h1>No questions yet</h1><p><a href="#/subjects/' + s.id + '">Back to ' + esc(s.name) + '</a></p>', 'courses'); return; }
    var wantCount = parseInt((qs && qs.get('count')) || '', 10);
    var spq = parseInt((qs && qs.get('spq')) || '60', 10);
    if ([30, 60, 90, 120].indexOf(spq) < 0) spq = 60;
    if (!isNaN(wantCount) && wantCount > 0 && wantCount < items.length) {
      var unseenM = [], seenM = [];
      items.forEach(function (it) { ((progress.answered && progress.answered[s.id + ':' + it.t.id + ':' + it.qi] != null) ? seenM : unseenM).push(it); });
      var shufM = function (a) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var tmp = a[i]; a[i] = a[j]; a[j] = tmp; } return a; };
      items = shufM(unseenM).concat(shufM(seenM)).slice(0, wantCount);
    }
    var M = { idx: 0, answers: {}, flagged: {}, left: Math.max(60, items.length * spq), done: false, auto: false, timer: 0 };
    function answeredCount() { return Object.keys(M.answers).length; }
    function headerHTML() {
      return '<div class="mock-head"><strong>' + esc(s.name) + ' mock exam</strong><span class="tag" style="background:var(--stage-2);color:var(--on-stage);border-color:var(--stage-2)">' + items.length + ' questions</span>' +
        '<span class="small" style="color:var(--on-stage-muted)">' + answeredCount() + ' of ' + items.length + ' answered</span>' +
        '<span class="timer mono" data-timer>' + fmtTime(M.left) + '</span></div>';
    }
    function questionHTML() {
      var it = items[M.idx], q = it.q;
      var picked = M.answers[M.idx];
      var html = '<fieldset class="opt-set" style="margin-bottom:0"><legend>Question ' + (M.idx + 1) + ' of ' + items.length +
        ' <span class="tag alt" style="margin-inline-start:6px">' + esc(it.t.name) + '</span>' +
        ' <span class="tag" style="margin-inline-start:6px">' + esc(q.yearTag || '') + '</span></legend>';
      html += '<p class="qstem">' + esc(q.q) + '</p>';
      q.options.forEach(function (opt, oi) {
        html += '<label class="opt"><input type="radio" name="mockOpt" value="' + oi + '"' + (picked === oi ? ' checked' : '') + '><span class="letter" aria-hidden="true">' + 'ABCD'[oi] + '</span><span>' + esc(opt) + '</span></label>';
      });
      html += '</fieldset>';
      html += '<div class="actions" style="justify-content:space-between">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-mock="prev"' + (M.idx === 0 ? ' disabled' : '') + '>Previous</button>' +
        '<span style="display:flex;gap:8px;flex-wrap:wrap">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-mock="flag" aria-pressed="' + !!M.flagged[M.idx] + '">' + ICON.flag + (M.flagged[M.idx] ? ' Flagged' : ' Flag for review') + '</button>' +
        (M.idx === items.length - 1
          ? '<button type="button" class="btn btn-primary btn-sm" data-mock="submit-open">Submit mock</button>'
          : '<button type="button" class="btn btn-primary btn-sm" data-mock="next">Next</button>') +
        '</span></div>';
      return html;
    }
    function navigatorHTML() {
      var btns = items.map(function (_, i) {
        var cls = 'nav-btn' + (M.answers[i] != null ? ' answered' : '') + (i === M.idx ? ' current' : '');
        return '<button type="button" class="' + cls + '" data-navq="' + i + '" aria-label="Question ' + (i + 1) + (M.answers[i] != null ? ', answered' : ', not answered') + (M.flagged[i] ? ', flagged' : '') + (i === M.idx ? ', current' : '') + '">' + (i + 1) +
          (M.flagged[i] ? '<span class="flag-mark" aria-hidden="true"></span>' : '') +
          (M.answers[i] != null ? '<span class="ans-mark" aria-hidden="true">✓</span>' : '') + '</button>';
      }).join('');
      return '<div class="side-card"><h3>Question navigator</h3><div class="navigator">' + btns + '</div>' +
        '<div class="nav-legend">' +
        '<span><i class="sw ans"></i>Answered</span>' +
        '<span><i class="sw cur"></i>Current question</span>' +
        '<span><i class="sw"></i>Not answered</span>' +
        '<span><i class="sw flg"></i>Flagged for review</span></div>' +
        '<p class="small muted" style="margin:14px 0 0">Flags and check marks are shapes as well as colours, so the navigator works without relying on colour alone.</p></div>';
    }
    function paint() {
      var dock = $('#mockDock'); if (!dock) return;
      dock.innerHTML = '<div class="mock-layout"><div>' + questionHTML() + '</div><div>' + navigatorHTML() + '</div></div>';
      bindMock();
      var tm = $('[data-timer]');
      if (tm) { tm.textContent = fmtTime(M.left); tm.classList.toggle('low', M.left < 60); }
    }
    function bindMock() {
      $all('input[name="mockOpt"]').forEach(function (r) {
        r.addEventListener('change', function () {
          M.answers[M.idx] = parseInt(r.value, 10);
          var head = $('[data-mock-head]');
          if (head) head.innerHTML = headerHTML();
          var nav = $('.mock-layout > div:last-child');
          if (nav) { nav.innerHTML = navigatorHTML(); bindMockNav(); }
        });
      });
      $all('[data-navq]').forEach(function (b) {
        b.addEventListener('click', function () { M.idx = parseInt(b.getAttribute('data-navq'), 10); paint(); });
      });
      function bindMockNav() { $all('[data-navq]').forEach(function (b) { b.addEventListener('click', function () { M.idx = parseInt(b.getAttribute('data-navq'), 10); paint(); }); }); }
      var prev = $('[data-mock="prev"]'), next = $('[data-mock="next"]'), flag = $('[data-mock="flag"]'), sub = $('[data-mock="submit-open"]');
      if (prev) prev.addEventListener('click', function () { if (M.idx > 0) { M.idx--; paint(); } });
      if (next) next.addEventListener('click', function () { if (M.idx < items.length - 1) { M.idx++; paint(); } });
      if (flag) flag.addEventListener('click', function () {
        if (M.flagged[M.idx]) delete M.flagged[M.idx]; else M.flagged[M.idx] = true;
        paint();
      });
      if (sub) sub.addEventListener('click', function () {
        var dlg = $('#mockConfirm');
        var msg = $('#mockConfirmMsg');
        if (msg) msg.textContent = 'You have answered ' + answeredCount() + ' of ' + items.length + ' questions. ' + (items.length - answeredCount()) + ' are unanswered and ' + Object.keys(M.flagged).length + ' are flagged. Submitting now ends the mock.';
        if (dlg && dlg.showModal) dlg.showModal(); else finish(false);
      });
    }
    function finish(auto) {
      M.done = true; M.auto = auto;
      clearInterval(M.timer);
      var dlg = $('#mockConfirm'); if (dlg && dlg.open) dlg.close();
      var correct = 0;
      items.forEach(function (it, i) { if (M.answers[i] === it.q.answer) correct++; });
      var pct = Math.round(correct / items.length * 100);
      // Record into the same progress store as practice.
      items.forEach(function (it, i) {
        if (M.answers[i] != null) {
          progress.answered[s.id + ':' + it.t.id + ':' + it.qi] = M.answers[i];
          progress.attempts += 1;
          if (M.answers[i] === it.q.answer) progress.correct += 1;
          recordReview(s.id + ':' + it.t.id + ':' + it.qi, M.answers[i] === it.q.answer);
          var tk = todayKey();
          progress.activity[tk] = (progress.activity[tk] || 0) + 1;
        }
      });
      if (asgId) {
        progress.assignmentDone = progress.assignmentDone || {};
        progress.assignmentDone[asgId] = { at: new Date().toISOString(), correct: correct, total: items.length };
      }
      saveProgress();
      var html = '<h1>Mock result</h1>' +
        (asgId ? notice('ok', 'Assignment recorded — your teacher can see this result in your class report.') : '') +
        (auto ? notice('warn', 'Time ran out, so this mock was submitted automatically.') : '') +
        '<div class="kpis">' +
        '<div class="kpi"><div class="v">' + correct + '/' + items.length + '</div><div class="l">Correct answers</div></div>' +
        '<div class="kpi"><div class="v">' + pct + '%</div><div class="l">Score</div></div>' +
        '<div class="kpi"><div class="v">' + answeredCount() + '/' + items.length + '</div><div class="l">Answered</div></div></div>' +
        '<div class="section-head"><h2>Review your answers</h2><span class="muted">Correct answers are shown with explanations. Spotted a problem? Use Report on that question.</span></div><div class="list">';
      items.forEach(function (it, i) {
        var mine = M.answers[i];
        var right = mine === it.q.answer;
        html += '<div class="card" style="border-left:6px solid ' + (right ? 'var(--green)' : 'var(--danger)') + '"><p style="margin-bottom:4px"><strong>Q' + (i + 1) + '. ' + esc(it.q.q) + '</strong></p>' +
          '<p class="small" style="margin-bottom:4px;color:var(--muted)">' + esc(it.t.name) + '. You chose ' + (mine == null ? 'no answer' : '“' + esc(it.q.options[mine]) + '”') + '. Correct: <strong>“' + esc(it.q.options[it.q.answer]) + '”</strong>.</p>' +
          '<p class="small muted" style="margin-bottom:0">' + esc(it.q.explanation || '') + '</p>' +
          (it.q.id ? '<div class="actions review-report-row"><button type="button" class="btn btn-quiet btn-sm" data-report-q="' + esc(it.q.id) + '" data-report-label="' + esc((it.t ? it.t.name : t.name) + ' — ' + it.q.q.slice(0, 80)) + '">Report this question for review</button><a class="btn btn-ghost btn-sm" href="#/chat?mode=review&subject=' + esc(s.id) + '&topic=' + esc(it.t ? it.t.id : t.id) + '&q=' + esc(it.q.id) + '&auto=1">' + ICON.spark + ' Get AI detailed step-by-step explanation for this answer</a></div>' : '') + '</div>';
      });
      var suggM = suggestNext();
      html += '</div>' + suggestionCardHTML(suggM) + '<div class="actions"><a class="btn btn-primary" href="#/subjects/' + s.id + '/mock?count=' + items.length + '&spq=' + spq + '">Retry mock</a><a class="btn btn-ghost" href="#/subjects/' + s.id + '">Back to ' + esc(s.name) + '</a><a class="btn btn-ghost" href="#/progress">View progress</a></div>';
      render(html, 'courses');
    }
    var html = crumb([{ label: 'Home', href: '#/' }, { label: s.name, href: '#/subjects/' + s.id }, { label: 'Mock exam', href: '#' }]);
    html += '<div data-mock-head>' + headerHTML() + '</div>' +
      '<p class="small muted">Answer in any order using the navigator. Flag anything you want to return to. The mock submits itself when the timer ends.</p>' +
      '<div id="mockDock"></div>' +
      '<dialog class="confirm" id="mockConfirm" aria-labelledby="mockConfirmTitle">' +
      '<h2 id="mockConfirmTitle">Submit this mock?</h2><p id="mockConfirmMsg" class="muted"></p>' +
      '<div class="actions" style="justify-content:flex-end"><button type="button" class="btn btn-ghost btn-sm" data-close>Keep working</button>' +
      '<button type="button" class="btn btn-primary btn-sm" id="mockSubmitBtn">Submit mock</button></div></dialog>';
    render(html, 'courses');
    paint();
    var closeBtn = $('[data-close]');
    if (closeBtn) closeBtn.addEventListener('click', function () { var d = $('#mockConfirm'); if (d) d.close(); });
    var submitBtn = $('#mockSubmitBtn');
    if (submitBtn) submitBtn.addEventListener('click', function () { finish(false); });
    M.timer = every(function () {
      if (M.done) return;
      M.left -= 1;
      var tm = $('[data-timer]');
      if (tm) { tm.textContent = fmtTime(Math.max(0, M.left)); tm.classList.toggle('low', M.left < 60); }
      if (M.left <= 0) finish(true);
    }, 1000);
    timers.push(M.timer);
  }

  /* ---------- Per-lesson test (Mock mode for one topic) ---------- */
  // Smart Timer heuristic (transparent, adaptive suggestion — not AI magic).
  // Inputs come only from the progress object via topicStats()/subjectStats():
  //   - >= 3 answered on this topic  -> use this topic's accuracy
  //   - else >= 5 answered in subject -> use this subject's accuracy
  //   - else -> default 75 seconds/question
  // With an accuracy: secPerQ = round(60 * (2 - acc/100)) clamped to 60..120
  //   (100% -> 60s, 80% -> 72s, 50% -> 90s, 0% -> 120s; lower accuracy = more time).
  // Minutes = ceil(secPerQ * questionCount / 60), clamped to 5..60.
  function lessonSmartTimer(s, t) {
    var total = (t.questions || []).length;
    var ts = topicStats(s.id, t);
    var ss = subjectStats(s.id);
    var secPerQ, acc = null, att = 0, scope = '';
    if (ts.att >= 3 && ts.acc != null) { acc = ts.acc; att = ts.att; scope = 'this topic'; }
    else if (ss.att >= 5 && ss.acc != null) { acc = ss.acc; att = ss.att; scope = 'this subject'; }
    if (acc != null) secPerQ = Math.max(60, Math.min(120, Math.round(60 * (2 - acc / 100))));
    else secPerQ = 75;
    var rawMin = Math.ceil((secPerQ * total) / 60);
    var minutes = Math.max(5, Math.min(60, rawMin));
    var clampedNote = minutes !== rawMin ? ' (clamped to the 5-60 minute range)' : '';
    var reason;
    if (acc != null) {
      reason = 'Smart Timer suggests ' + minutes + ' min — ' + secPerQ + ' seconds per question, scaled from your ' + acc + '% accuracy on ' + scope + ' (' + att + ' answered so far). Adaptive suggestion from your past answers, not AI magic.' + clampedNote;
    } else {
      reason = 'Smart Timer suggests ' + minutes + ' min — 75 seconds per question, the default until you have at least 3 answers on this topic or 5 in this subject. Adaptive suggestion from your past answers, not AI magic.' + clampedNote;
    }
    return { minutes: minutes, secPerQ: secPerQ, acc: acc, att: att, scope: scope, reason: reason };
  }

  function viewLessonTest(subjectId, topicId, qs) {
    var s = subjectOf(subjectId);
    if (!s) { render('<h1>Subject not found</h1>', 'home'); return; }
    var t = null;
    s.topics.forEach(function (x) { if (x.id === topicId) t = x; });
    if (!t) { render('<h1>Topic not found</h1><p><a href="#/subjects/' + s.id + '">Back to ' + esc(s.name) + '</a></p>', 'courses'); return; }
    var courseId = qs.get('course') || '';
    if ((qs.get('mode') || '') === 'study') {
      viewTopic(subjectId, topicId, qs);
      var ps = $('#practiceSection');
      if (ps) ps.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
      return;
    }
    var items = (t.questions || []).map(function (q, qi) { return { q: q, qi: qi }; });
    if (!items.length) { render('<h1>No questions yet</h1><p><a href="#/subjects/' + s.id + '">Back to ' + esc(s.name) + '</a></p>', 'courses'); return; }
    var smart = lessonSmartTimer(s, t);
    var rawMin = qs.get('minutes');
    var minutes = smart.minutes;
    var smartUsed = !rawMin || rawMin === 'smart';
    if (!smartUsed) {
      var nMin = parseInt(rawMin, 10);
      if (!isNaN(nMin) && nMin > 0) minutes = Math.max(1, Math.min(60, nMin));
      else smartUsed = true;
    }
    var L = { idx: 0, answers: {}, flagged: {}, left: minutes * 60, done: false, auto: false, timer: 0 };
    function answeredCount() { return Object.keys(L.answers).length; }
    function headerHTML() {
      return '<div class="mock-head ltest-head"><strong>' + esc(t.name) + ' — Mock test</strong><span class="tag" style="background:var(--stage-2);color:var(--on-stage);border-color:var(--stage-2)">' + items.length + ' questions</span>' +
        '<span class="small" style="color:var(--on-stage-muted)">' + answeredCount() + ' of ' + items.length + ' answered</span>' +
        '<span class="timer mono ltest-timer" data-ltest-timer aria-label="Time remaining">' + fmtTime(L.left) + '</span></div>';
    }
    function questionHTML() {
      var it = items[L.idx], q = it.q;
      var picked = L.answers[L.idx];
      var html = '<fieldset class="opt-set" style="margin-bottom:0"><legend>Question ' + (L.idx + 1) + ' of ' + items.length +
        ' <span class="tag alt" style="margin-inline-start:6px">' + esc(t.name) + '</span>' +
        ' <span class="tag" style="margin-inline-start:6px">' + esc(q.yearTag || '') + '</span></legend>';
      html += '<p class="qstem">' + esc(q.q) + '</p>';
      q.options.forEach(function (opt, oi) {
        html += '<label class="opt"><input type="radio" name="ltestOpt" value="' + oi + '"' + (picked === oi ? ' checked' : '') + '><span class="letter" aria-hidden="true">' + 'ABCD'[oi] + '</span><span>' + esc(opt) + '</span></label>';
      });
      html += '</fieldset>';
      html += '<div class="actions" style="justify-content:space-between">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-ltest="prev"' + (L.idx === 0 ? ' disabled' : '') + '>Previous</button>' +
        '<span style="display:flex;gap:8px;flex-wrap:wrap">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-ltest="flag" aria-pressed="' + !!L.flagged[L.idx] + '">' + ICON.flag + (L.flagged[L.idx] ? ' Flagged' : ' Flag for review') + '</button>' +
        (q.id ? '<button type="button" class="btn btn-quiet btn-sm" data-report-q="' + esc(q.id) + '" data-report-label="' + esc(t.name + ' — ' + q.q.slice(0, 80)) + '">Report</button>' : '') +
        (L.idx === items.length - 1 ? '' : '<button type="button" class="btn btn-ghost btn-sm" data-ltest="submit-open">Submit test</button>') +
        (L.idx === items.length - 1
          ? '<button type="button" class="btn btn-primary btn-sm" data-ltest="submit-open">Submit test</button>'
          : '<button type="button" class="btn btn-primary btn-sm" data-ltest="next">Next</button>') +
        '</span></div>';
      return html;
    }
    function navigatorHTML() {
      var btns = items.map(function (_, i) {
        var cls = 'nav-btn' + (L.answers[i] != null ? ' answered' : '') + (i === L.idx ? ' current' : '');
        return '<button type="button" class="' + cls + '" data-ltest-navq="' + i + '" aria-label="Question ' + (i + 1) + (L.answers[i] != null ? ', answered' : ', not answered') + (L.flagged[i] ? ', flagged' : '') + (i === L.idx ? ', current' : '') + '">' + (i + 1) +
          (L.flagged[i] ? '<span class="flag-mark" aria-hidden="true"></span>' : '') +
          (L.answers[i] != null ? '<span class="ans-mark" aria-hidden="true">✓</span>' : '') + '</button>';
      }).join('');
      return '<div class="side-card"><h3>Question navigator</h3><div class="navigator">' + btns + '</div>' +
        '<div class="nav-legend">' +
        '<span><i class="sw ans"></i>Answered</span>' +
        '<span><i class="sw cur"></i>Current question</span>' +
        '<span><i class="sw"></i>Not answered</span>' +
        '<span><i class="sw flg"></i>Flagged for review</span></div>' +
        '<p class="small muted" style="margin:14px 0 0">Flags and check marks are shapes as well as colours, so the navigator works without relying on colour alone.</p></div>';
    }
    function paint() {
      var dock = $('#ltestDock'); if (!dock) return;
      dock.innerHTML = '<div class="mock-layout ltest-layout"><div>' + questionHTML() + '</div><div>' + navigatorHTML() + '</div></div>';
      bindLtest();
      var tm = $('[data-ltest-timer]');
      if (tm) { tm.textContent = fmtTime(L.left); tm.classList.toggle('low', L.left < 60); }
    }
    function bindLtestNav() {
      $all('[data-ltest-navq]').forEach(function (b) {
        b.addEventListener('click', function () { L.idx = parseInt(b.getAttribute('data-ltest-navq'), 10); paint(); });
      });
    }
    function bindLtest() {
      $all('input[name="ltestOpt"]').forEach(function (r) {
        r.addEventListener('change', function () {
          L.answers[L.idx] = parseInt(r.value, 10);
          var head = $('[data-ltest-head]');
          if (head) head.innerHTML = headerHTML();
          var nav = $('.ltest-layout > div:last-child');
          if (nav) { nav.innerHTML = navigatorHTML(); bindLtestNav(); }
        });
      });
      bindLtestNav();
      var prev = $('[data-ltest="prev"]'), next = $('[data-ltest="next"]'), flag = $('[data-ltest="flag"]');
      if (prev) prev.addEventListener('click', function () { if (L.idx > 0) { L.idx--; paint(); } });
      if (next) next.addEventListener('click', function () { if (L.idx < items.length - 1) { L.idx++; paint(); } });
      if (flag) flag.addEventListener('click', function () {
        if (L.flagged[L.idx]) delete L.flagged[L.idx]; else L.flagged[L.idx] = true;
        paint();
      });
      $all('[data-ltest="submit-open"]').forEach(function (sub) {
        sub.addEventListener('click', function () {
          var dlg = $('#ltestConfirm');
          var msg = $('#ltestConfirmMsg');
          if (msg) msg.textContent = 'You have answered ' + answeredCount() + ' of ' + items.length + ' questions. ' + (items.length - answeredCount()) + ' are unanswered and ' + Object.keys(L.flagged).length + ' are flagged. Submitting now ends this test.';
          if (dlg && dlg.showModal) dlg.showModal(); else finish(false);
        });
      });
    }
    function finish(auto) {
      if (L.done) return;
      L.done = true; L.auto = auto;
      clearInterval(L.timer);
      var dlg = $('#ltestConfirm'); if (dlg && dlg.open) dlg.close();
      var correct = 0;
      items.forEach(function (it, i) { if (L.answers[i] === it.q.answer) correct++; });
      var pct = Math.round(correct / items.length * 100);
      // Record answered questions into the same progress store as practice (unanswered are not attempts).
      items.forEach(function (it, i) {
        if (L.answers[i] != null) {
          progress.answered[s.id + ':' + t.id + ':' + it.qi] = L.answers[i];
          progress.attempts += 1;
          if (L.answers[i] === it.q.answer) progress.correct += 1;
          recordReview(s.id + ':' + t.id + ':' + it.qi, L.answers[i] === it.q.answer);
          var tk = todayKey();
          progress.activity[tk] = (progress.activity[tk] || 0) + 1;
        }
      });
      var asgIdL = qs && qs.get ? qs.get('asg') : '';
      if (asgIdL) {
        progress.assignmentDone = progress.assignmentDone || {};
        progress.assignmentDone[asgIdL] = { at: new Date().toISOString(), correct: correct, total: items.length };
      }
      saveProgress();
      var html = '<h1>Lesson test result</h1>' +
        (asgIdL ? notice('ok', 'Assignment recorded — your teacher can see this result in your class report.') : '') +
        '<p class="muted" style="margin-top:0">' + esc(t.name) + ' · ' + esc(s.name) + ' · ' + minutes + ' minute' + (minutes === 1 ? '' : 's') + (smartUsed ? ' (Smart Timer)' : '') + '</p>' +
        (auto ? notice('warn', 'Time ran out, so this test was submitted automatically.') : '') +
        '<div class="kpis">' +
        '<div class="kpi"><div class="v">' + correct + '/' + items.length + '</div><div class="l">Correct answers</div></div>' +
        '<div class="kpi"><div class="v">' + pct + '%</div><div class="l">Score</div></div>' +
        '<div class="kpi"><div class="v">' + answeredCount() + '/' + items.length + '</div><div class="l">Answered</div></div></div>' +
        '<div class="section-head"><h2>Review your answers</h2><span class="muted">Correct answers are shown with explanations. Spotted a problem? Use Report on that question.</span></div><div class="list">';
      items.forEach(function (it, i) {
        var mine = L.answers[i];
        var right = mine === it.q.answer;
        html += '<div class="card" style="border-left:6px solid ' + (right ? 'var(--green)' : 'var(--danger)') + '"><p style="margin-bottom:4px"><strong>Q' + (i + 1) + '. ' + esc(it.q.q) + '</strong></p>' +
          '<p class="small" style="margin-bottom:4px;color:var(--muted)">You chose ' + (mine == null ? 'no answer' : '“' + esc(it.q.options[mine]) + '”') + '. Correct: <strong>“' + esc(it.q.options[it.q.answer]) + '”</strong>.</p>' +
          '<p class="small muted" style="margin-bottom:0">' + esc(it.q.explanation || '') + '</p>' +
          (it.q.id ? '<div class="actions review-report-row"><button type="button" class="btn btn-quiet btn-sm" data-report-q="' + esc(it.q.id) + '" data-report-label="' + esc((it.t ? it.t.name : t.name) + ' — ' + it.q.q.slice(0, 80)) + '">Report this question for review</button><a class="btn btn-ghost btn-sm" href="#/chat?mode=review&subject=' + esc(s.id) + '&topic=' + esc(it.t ? it.t.id : t.id) + '&q=' + esc(it.q.id) + '&auto=1">' + ICON.spark + ' Get AI detailed step-by-step explanation for this answer</a></div>' : '') + '</div>';
      });
      html += '</div><div class="actions"><a class="btn btn-primary" href="#/subjects/' + s.id + '/topics/' + t.id + '/test?mode=mock&minutes=' + minutes + '">Retry test</a><a class="btn btn-ghost" href="#/subjects/' + s.id + (courseId ? '?course=' + esc(courseId) : '') + '">Back to ' + esc(s.name) + '</a><a class="btn btn-ghost" href="#/progress">View progress</a></div>';
      // Suggested next: suggestion engine (parallel agent) fills #lessonSuggestion later — intentionally left empty here.
      html += '<div id="lessonSuggestion" class="ltest-suggestion"><!-- Suggested next: filled by the suggestion engine --></div>';
      render(html, 'courses');
    }
    var html = crumb([{ label: 'Home', href: '#/' }, { label: s.name, href: '#/subjects/' + s.id + (courseId ? '?course=' + courseId : '') }, { label: t.name, href: '#/subjects/' + s.id + '/topics/' + t.id + (courseId ? '?course=' + courseId : '') }, { label: 'Lesson test', href: '#' }]);
    html += '<div data-ltest-head>' + headerHTML() + '</div>' +
      '<p class="small muted ltest-meta">' + minutes + ' minute' + (minutes === 1 ? '' : 's') + ' · ' + (smartUsed ? 'Smart Timer' : 'Chosen timer') + ' — ' + esc(smart.reason) + '</p>' +
      '<p class="small muted">Answer in any order using the navigator. Flag anything you want to return to. The test submits itself when the timer ends.</p>' +
      '<div id="ltestDock"></div>' +
      '<dialog class="confirm ltest-confirm" id="ltestConfirm" aria-labelledby="ltestConfirmTitle">' +
      '<h2 id="ltestConfirmTitle">Submit this test?</h2><p id="ltestConfirmMsg" class="muted"></p>' +
      '<div class="actions" style="justify-content:flex-end"><button type="button" class="btn btn-ghost btn-sm" data-ltest-close>Keep working</button>' +
      '<button type="button" class="btn btn-primary btn-sm" id="ltestSubmitBtn">Submit test</button></div></dialog>';
    render(html, 'courses');
    paint();
    var closeBtn = $('[data-ltest-close]');
    if (closeBtn) closeBtn.addEventListener('click', function () { var d = $('#ltestConfirm'); if (d) d.close(); });
    var submitBtn = $('#ltestSubmitBtn');
    if (submitBtn) submitBtn.addEventListener('click', function () { finish(false); });
    L.timer = every(function () {
      if (L.done) return;
      L.left -= 1;
      var tm = $('[data-ltest-timer]');
      if (tm) { tm.textContent = fmtTime(Math.max(0, L.left)); tm.classList.toggle('low', L.left < 60); }
      if (L.left <= 0) finish(true);
    }, 1000);
  }

  /* ---------- Auth ---------- */
  function pwField(id, label, auto, helpId) {
    return '<div class="field"><label class="flabel" for="' + id + '">' + label + '</label>' +
      '<div class="input-wrap"><input class="text-input" id="' + id + '" name="password" type="password" autocomplete="' + auto + '" required ' +
      (helpId ? 'aria-describedby="' + helpId + '"' : '') + '>' +
      '<button type="button" class="pw-toggle" data-pw-toggle="' + id + '" aria-pressed="false">Show</button></div>' +
      (helpId ? '<p class="small muted" id="' + helpId + '" style="margin-top:6px">At least 8 characters, with a letter and a number.</p>' : '') +
      '<p class="field-error" id="' + id + '-err" role="alert"></p></div>';
  }
  function bindPwToggles() {
    $all('[data-pw-toggle]').forEach(function (b) {
      b.addEventListener('click', function () {
        var input = document.getElementById(b.getAttribute('data-pw-toggle'));
        if (!input) return;
        var show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        b.setAttribute('aria-pressed', show ? 'true' : 'false');
        b.textContent = show ? 'Hide' : 'Show';
      });
    });
  }
  function fieldError(inputId, msg) {
    var input = $('#' + inputId), err = $('#' + inputId + '-err');
    if (input) input.setAttribute('aria-invalid', msg ? 'true' : 'false');
    if (err) { err.textContent = msg || ''; err.classList.toggle('show', !!msg); }
    return !msg;
  }
  function viewLogin(qs) {
    var next = qs.get('next') || '#/';
    var html = '<div class="auth-wrap"><div class="auth-box">' +
      '<img class="auth-logo" src="assets/scienceprep-logo.svg" alt="">' +
      '<h1 style="font-size:1.7rem">Welcome back</h1><p class="muted">Sign in to continue your learning.</p>' +
      '<form id="loginForm" novalidate>' +
      '<div class="field"><label class="flabel" for="li-email">Email address</label><input class="text-input" id="li-email" name="email" type="email" autocomplete="email" required><p class="field-error" id="li-email-err" role="alert"></p></div>' +
      pwField('li-pass', 'Password', 'current-password') +
      '<button class="btn btn-primary btn-block" type="submit" id="loginBtn">Sign in</button></form>' +
      '<p class="small" style="text-align:center;margin-top:16px">Don’t have an account? <a href="#/signup">Sign up</a></p>' +
      '<p class="small muted" style="text-align:center">' + (apiMode ? 'Your account and progress sync with the SciencePrep server.' : 'Preview build: accounts are stored on this device until the backend connects.') + '</p>' +
      '</div></div>';
    render(html, 'home');
    bindPwToggles();
    var first = $('#li-email'); if (first) first.focus();
    $('#loginForm').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var email = $('#li-email').value.trim().toLowerCase();
      var pass = $('#li-pass').value;
      var ok = true;
      ok = fieldError('li-email', /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? '' : 'Enter a valid email address.') && ok;
      ok = fieldError('li-pass', pass.length >= 8 ? '' : 'Enter your password (at least 8 characters).') && ok;
      if (!ok) return;
      var btn = $('#loginBtn');
      btn.disabled = true; btn.innerHTML = '<span class="spinner" aria-hidden="true"></span>Signing in…';
      if (!apiMode) {
        setTimeout(function () {
          user = { name: email.split('@')[0].replace(/[._-]/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); }), email: email, courseId: (user && user.courseId) || null };
          saveJSON(LS_USER, user);
          renderAuthArea();
          location.hash = next;
        }, reducedMotion() ? 0 : 400);
        return;
      }
      apiFetch('/api/auth/login', { method: 'POST', body: { email: email, password: pass } })
        .then(function (r) {
          setApiToken(r.token); user = r.user; saveJSON(LS_USER, user); renderAuthArea();
          return pullProgress();
        })
        .then(function () { location.hash = next; })
        .catch(function (err) {
          btn.disabled = false; btn.textContent = 'Sign in';
          fieldError('li-pass', err.status === 401 ? 'Email or password is not correct.' : (err.message || 'Could not sign in. Try again.'));
        });
    });
  }
  function viewSignup(qs) {
    var html = '<div class="auth-wrap"><div class="auth-box">' +
      '<img class="auth-logo" src="assets/scienceprep-logo.svg" alt="">' +
      '<h1 style="font-size:1.7rem">Create account</h1><p class="muted">Join and start preparing for your entrance exams.</p>' +
      '<form id="signupForm" novalidate>' +
      '<div class="field"><label class="flabel" for="su-name">Full name</label><input class="text-input" id="su-name" name="name" type="text" autocomplete="name" required><p class="field-error" id="su-name-err" role="alert"></p></div>' +
      '<div class="field"><label class="flabel" for="su-email">Email address</label><input class="text-input" id="su-email" name="email" type="email" autocomplete="email" required><p class="field-error" id="su-email-err" role="alert"></p></div>' +
      pwField('su-pass', 'Password', 'new-password', 'su-pass-help') +
      '<button class="btn btn-primary btn-block" type="submit" id="signupBtn">Create account</button></form>' +
      '<p class="small" style="text-align:center;margin-top:16px">Already have an account? <a href="#/login">Log in</a></p>' +
      '</div></div>';
    render(html, 'home');
    bindPwToggles();
    var first = $('#su-name'); if (first) first.focus();
    $('#signupForm').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var name = $('#su-name').value.trim();
      var email = $('#su-email').value.trim().toLowerCase();
      var pass = $('#su-pass').value;
      var ok = true;
      ok = fieldError('su-name', name.length >= 2 ? '' : 'Please enter your full name.') && ok;
      ok = fieldError('su-email', /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? '' : 'Enter a valid email address.') && ok;
      ok = fieldError('su-pass', (pass.length >= 8 && /[A-Za-z]/.test(pass) && /\d/.test(pass)) ? '' : 'Password must be at least 8 characters, with a letter and a number.') && ok;
      if (!ok) return;
      var btn = $('#signupBtn');
      btn.disabled = true; btn.innerHTML = '<span class="spinner" aria-hidden="true"></span>Creating account…';
      if (!apiMode) {
        setTimeout(function () {
          user = { name: name, email: email, courseId: null };
          saveJSON(LS_USER, user);
          renderAuthArea();
          location.hash = '#/onboarding';
        }, reducedMotion() ? 0 : 400);
        return;
      }
      apiFetch('/api/auth/signup', { method: 'POST', body: { name: name, email: email, password: pass } })
        .then(function (r) {
          setApiToken(r.token); user = r.user; saveJSON(LS_USER, user); renderAuthArea();
          location.hash = '#/onboarding';
        })
        .catch(function (err) {
          btn.disabled = false; btn.textContent = 'Create account';
          fieldError('su-email', err.status === 409 ? 'An account with this email already exists. Log in instead.' : (err.message || 'Could not create account. Try again.'));
        });
    });
  }

  /* ---------- Onboarding wizard (Astryx form-wizard pattern) ---------- */
  var WZ = { step: 0, courseId: '', extra: {}, year: '', goal: '', daily: '' };
  function viewOnboarding() {
    if (!user) { location.hash = '#/login?next=' + encodeURIComponent('#/onboarding'); return; }
    WZ = { step: 0, university: user.university || '', courseId: user.courseId || '', extra: {}, year: user.examYear || '', goal: user.goal || '', daily: user.dailyTarget || '' };
    (user.extraSubjects || []).forEach(function (sid) { WZ.extra[sid] = true; });
    renderWizard();
  }
  function wzTrackHTML() {
    var labels = ['Choose university', 'Choose course', 'Confirm subjects', 'Exam year and goal'];
    return '<div class="wz-track" role="img" aria-label="Setup step ' + (WZ.step + 1) + ' of ' + labels.length + ': ' + labels[WZ.step] + '">' +
      labels.map(function (l, i) {
        var fill = i < WZ.step ? 1 : i === WZ.step ? 0.55 : 0;
        return '<div class="wz-seg"><div class="wz-bar"><i data-fill="' + fill + '" style="--fill:' + fill + '"></i></div><div class="wz-label' + (i === WZ.step ? ' on' : '') + '">' + l + '</div></div>';
      }).join('') + '</div>';
  }
  function renderWizard() {
    var html = '<div class="wizard">' + wzTrackHTML() + '<div id="wzBody"></div>' +
      '<div class="actions" style="justify-content:space-between;margin-top:22px">' +
      (WZ.step > 0
        ? '<button type="button" class="btn btn-ghost" id="wzBack">Back</button>'
        : '<a class="btn btn-quiet" href="#/">Skip for now</a>') +
      '<button type="button" class="btn btn-primary" id="wzNext">' + (WZ.step === 3 ? 'Finish setup' : 'Continue') + '</button></div>' +
      '<div id="wzAlert" style="margin-top:14px"></div></div>';
    render(html, 'onboarding');
    var body = $('#wzBody');
    if (WZ.step === 0) {
      body.innerHTML = '<h1>Choose your university</h1><p class="muted">Optional but powerful: pick your target university and your course list, subjects, JAMB cut-off target and JUPEB points will match it exactly. You can change this anytime in Settings.</p>' +
        '<div class="search-box">' + ICON.search.replace('<svg', '<svg width="19" height="19"') + '<input id="wzUniSearch" class="text-input" type="search" placeholder="Search universities" aria-label="Search universities"></div>' +
        '<div id="wzUniWrap"><p class="muted small">Loading university list…</p></div>';
      loadUniversities(function (data) {
        var wrap = $('#wzUniWrap'); if (!wrap) return;
        if (!data || !data.length) {
          wrap.innerHTML = '<div class="field"><label class="flabel" for="wzUniText">Your university</label><input class="text-input" id="wzUniText" placeholder="Type your university name" value="' + esc(WZ.university || '') + '"></div>';
          return;
        }
        wrap.innerHTML = '<div class="pick-list">' +
          '<label class="radio-card" data-wz-uni-search="not decided yet"><input type="radio" name="wzUni" value=""' + (!WZ.university ? ' checked' : '') + '><span><strong>Not decided yet</strong><br><span class="muted small">Use the standard course subject combinations</span></span></label>' +
          data.map(function (u) {
            var v = u.shortName || u.name;
            return '<label class="radio-card" data-wz-uni-search="' + esc((u.name + ' ' + (u.state || '') + ' ' + v).toLowerCase()) + '"><input type="radio" name="wzUni" value="' + esc(v) + '"' + (WZ.university === v ? ' checked' : '') + '><span><strong>' + esc(u.name) + '</strong> <span class="tag">' + esc(u.type || '') + '</span><br><span class="muted small">' + esc(u.state || '') + ' · ' + (u.courses || []).length + ' courses listed</span></span></label>';
          }).join('') + '</div>';
        var si = $('#wzUniSearch');
        if (si) si.addEventListener('input', function () {
          var q2 = si.value.trim().toLowerCase();
          $all('[data-wz-uni-search]').forEach(function (card) {
            card.hidden = !!q2 && card.getAttribute('data-wz-uni-search').indexOf(q2) === -1;
          });
        });
        $all('input[name="wzUni"]').forEach(function (r) {
          r.addEventListener('change', function () { WZ.university = r.value; });
        });
      });
    } else if (WZ.step === 1) {
      var uniObjW = null, allowedIds = null;
      if (WZ.university && UNI_DATA) {
        uniObjW = UNI_DATA.filter(function (u) { return (u.shortName || u.name) === WZ.university; })[0] || null;
        if (uniObjW) {
          allowedIds = {};
          (uniObjW.courses || []).forEach(function (c) { if (c.courseId) allowedIds[c.courseId] = 1; });
          if (!Object.keys(allowedIds).length) allowedIds = null;
        }
      }
      var cards = '';
      DATA.faculties.forEach(function (f) {
        cards += '<div class="section-head" style="margin-top:18px"><h2 style="font-size:1.15rem">' + esc(f.name) + '</h2></div><div class="pick-list" data-wz-group>';
        f.courses.forEach(function (c) {
          if (allowedIds && !allowedIds[c.id]) return;
          cards += '<label class="radio-card" data-wz-search="' + esc((c.name + ' ' + f.name).toLowerCase()) + '"><input type="radio" name="wzCourse" value="' + c.id + '"' + (WZ.courseId === c.id ? ' checked' : '') + '><span><strong>' + esc(c.name) + '</strong><br><span class="muted small">' + esc(courseSubjects(c).map(function (s) { return s.name; }).join(', ')) + '</span></span></label>';
        });
        cards += '</div>';
      });
      body.innerHTML = '<h1>Choose your course</h1>' + (uniObjW ? '<p class="muted">Showing courses offered at <strong>' + esc(uniObjW.name) + '</strong>. Subjects load automatically in the next step.</p>' : '<p class="muted">Pick the course you are working towards. Subjects load automatically in the next step.</p>') +
        '<div class="search-box">' + ICON.search.replace('<svg', '<svg width="19" height="19"') + '<input id="wzSearch" class="text-input" type="search" placeholder="Search courses" aria-label="Search courses"></div>' +
        '<div id="wzEmpty" class="empty-state" hidden><h3>No courses match</h3><p>Try a different search word.</p></div>' + cards;
      var si = $('#wzSearch');
      si.addEventListener('input', function () {
        var q = si.value.trim().toLowerCase(), any = false;
        $all('[data-wz-search]').forEach(function (card) {
          var show = !q || card.getAttribute('data-wz-search').indexOf(q) !== -1;
          card.hidden = !show; if (show) any = true;
        });
        $all('[data-wz-group]').forEach(function (g) { g.hidden = !$all('[data-wz-search]:not([hidden])', g).length; });
        $('#wzEmpty').hidden = any;
      });
      $all('input[name="wzCourse"]').forEach(function (r) {
        r.addEventListener('change', function () { WZ.courseId = r.value; });
      });
      $all('[data-wz-group]').forEach(function (g) {
        var has = $all('label', g).length > 0;
        g.hidden = !has;
        var headEl = g.previousElementSibling;
        if (headEl && headEl.classList.contains('section-head')) headEl.hidden = !has;
      });
    } else if (WZ.step === 2) {
      var uniObjW2 = null, uniEntryW = null, uniExtraIds = [];
      if (WZ.university && UNI_DATA) {
        uniObjW2 = UNI_DATA.filter(function (u) { return (u.shortName || u.name) === WZ.university; })[0] || null;
        if (uniObjW2) {
          uniEntryW = (uniObjW2.courses || []).filter(function (c) { return c.courseId === WZ.courseId; })[0] || null;
        }
      }
      var found = findCourse(WZ.courseId);
      var c = found ? found.course : null;
      var rows = '';
      if (c) {
        courseSubjects(c).forEach(function (s) {
          rows += '<label class="radio-card"><input type="checkbox" checked disabled><span><strong>' + esc(s.name) + '</strong> <span class="tag ok">Required</span><br><span class="muted small">' + s.topics.length + ' topics. Included for this course.</span></span></label>';
        });
        if (uniEntryW) {
          var nameMapW = { 'English Language': 'english', 'Mathematics': 'mathematics', 'Physics': 'physics', 'Chemistry': 'chemistry', 'Biology': 'biology', 'Further Mathematics': 'furtherMathematics' };
          var reqIdsW = courseSubjects(c).map(function (s) { return s.id; });
          (uniEntryW.utmeSubjects || []).forEach(function (nm) {
            var sid2 = nameMapW[nm];
            if (sid2 && reqIdsW.indexOf(sid2) === -1 && uniExtraIds.indexOf(sid2) === -1) {
              uniExtraIds.push(sid2);
              WZ.extra[sid2] = true;
            }
          });
          uniExtraIds.forEach(function (sid2) {
            var s2 = subjectOf(sid2); if (!s2) return;
            rows += '<label class="radio-card"><input type="checkbox" checked disabled><span><strong>' + esc(s2.name) + '</strong> <span class="tag warn">Required by ' + esc(uniObjW2 ? uniObjW2.name : 'your university') + '</span><br><span class="muted small">In this university’s UTME combination for your course.</span></span></label>';
          });
        }
        (c.altSubjects || []).forEach(function (sid) {
          var s = subjectOf(sid); if (!s) return;
          rows += '<label class="radio-card"><input type="checkbox" data-wz-extra="' + sid + '"' + (WZ.extra[sid] ? ' checked' : '') + '><span><strong>' + esc(s.name) + '</strong> <span class="tag warn">Optional alternative</span><br><span class="muted small">Some universities accept this in place of a listed science subject. Add it to follow its topics too.</span></span></label>';
        });
      }
      var uniInfoHtml = '';
      if (uniEntryW && uniObjW2) {
        var chipsW = '';
        if (uniEntryW.jambCutoff) chipsW += '<span class="tag alt">JAMB target: ' + esc(uniEntryW.jambCutoff.score) + ' (' + esc(uniEntryW.jambCutoff.year || '') + ')</span>';
        if (uniEntryW.jupeb) chipsW += '<span class="tag">' + (uniEntryW.jupeb.minPoints ? 'JUPEB: at least ' + esc(uniEntryW.jupeb.minPoints) + ' points' : 'JUPEB accepted — see university notes') + '</span>';
        uniInfoHtml = '<div class="notice ok" style="display:block;margin-bottom:16px"><strong>' + esc(uniObjW2.name) + ' — ' + esc(uniEntryW.universityCourseName || WZ.courseId) + '</strong>' +
          '<p class="small" style="margin:8px 0 4px">UTME subjects: ' + (uniEntryW.utmeSubjects || []).map(function (s2) { return '<span class="chip">' + esc(s2) + '</span>'; }).join(' ') + '</p>' +
          (uniEntryW.olevelCredits ? '<p class="small" style="margin:0">' + esc(uniEntryW.olevelCredits) + '</p>' : '') +
          (chipsW ? '<p style="display:flex;gap:6px;flex-wrap:wrap;margin:10px 0 0">' + chipsW + '</p>' : '') + '</div>';
      }
      body.innerHTML = '<h1>Confirm your subjects</h1>' + uniInfoHtml + '<p class="muted">' + (c ? 'For <strong>' + esc(c.name) + '</strong>, these subjects are required:' : 'Choose a course first.') + '</p><div class="pick-list">' + rows + '</div>' +
        '<p class="small muted" style="margin-top:12px">Required subjects are locked to this course. Always confirm your exact combination in your university brochure.</p>';
      $all('[data-wz-extra]').forEach(function (cb) {
        cb.addEventListener('change', function () { WZ.extra[cb.getAttribute('data-wz-extra')] = cb.checked; });
      });
    } else {
      body.innerHTML = '<h1>Exam year and goal</h1><p class="muted">This personalises your dashboard and the topics we recommend first.</p>' +
        '<div class="field"><label class="flabel" for="wzYear">Exam year</label><select class="text-input" id="wzYear">' +
        '<option value="">Not sure yet</option>' + [2027, 2028, 2029, 2030].map(function (y) { return '<option value="' + y + '"' + (String(WZ.year) === String(y) ? ' selected' : '') + '>' + y + ' intake</option>'; }).join('') + '</select></div>' +
        '<fieldset style="border:0;padding:0;margin:0 0 16px"><legend class="flabel">Your goal this season</legend><div class="pick-list">' +
        [['admission', 'Get admission this year'], ['foundation', 'Build a strong foundation'], ['catchup', 'Catch up before mock exams']].map(function (g) {
          return '<label class="radio-card"><input type="radio" name="wzGoal" value="' + g[0] + '"' + (WZ.goal === g[0] ? ' checked' : '') + '><span><strong>' + g[1] + '</strong></span></label>';
        }).join('') + '</div></fieldset>' +
        '<fieldset style="border:0;padding:0;margin:0"><legend class="flabel">Daily target</legend><div class="pick-list">' +
        [['15', '15 minutes a day'], ['30', '30 minutes a day'], ['60', '60 minutes a day']].map(function (g) {
          return '<label class="radio-card"><input type="radio" name="wzDaily" value="' + g[0] + '"' + (WZ.daily === g[0] ? ' checked' : '') + '><span><strong>' + g[1] + '</strong></span></label>';
        }).join('') + '</div></fieldset>';
      var ys = $('#wzYear'); if (ys) ys.addEventListener('change', function () { WZ.year = ys.value; });
      $all('input[name="wzGoal"]').forEach(function (r) { r.addEventListener('change', function () { WZ.goal = r.value; }); });
      $all('input[name="wzDaily"]').forEach(function (r) { r.addEventListener('change', function () { WZ.daily = r.value; }); });
    }
    var back = $('#wzBack');
    if (back) back.addEventListener('click', function () { WZ.step--; renderWizard(); });
    var next = $('#wzNext');
    next.addEventListener('click', function () {
      var alert = $('#wzAlert');
      if (WZ.step === 0) {
        var usel = $('input[name="wzUni"]:checked');
        var utext = $('#wzUniText');
        WZ.university = usel ? usel.value : (utext ? utext.value.trim() : '');
      }
      if (WZ.step === 1) {
        var sel = $('input[name="wzCourse"]:checked');
        if (sel) WZ.courseId = sel.value;
        if (!WZ.courseId) {
          alert.innerHTML = notice('err', 'Choose a course first, then continue.');
          return;
        }
      }
      if (WZ.step < 3) { WZ.step++; renderWizard(); return; }
      var gy = $('input[name="wzGoal"]:checked'); if (gy) WZ.goal = gy.value;
      var dy = $('input[name="wzDaily"]:checked'); if (dy) WZ.daily = dy.value;
      next.disabled = true;
      next.innerHTML = '<span class="spinner" aria-hidden="true"></span>Saving…';
      setTimeout(function () {
        user.courseId = WZ.courseId;
        user.university = WZ.university || null;
        user.extraSubjects = Object.keys(WZ.extra).filter(function (k) { return WZ.extra[k]; });
        user.examYear = WZ.year || null;
        user.goal = WZ.goal || null;
        user.dailyTarget = WZ.daily || null;
        saveJSON(LS_USER, user);
        profileSync({ courseId: user.courseId, university: user.university, extraSubjects: user.extraSubjects, examYear: user.examYear, goal: user.goal, dailyTarget: user.dailyTarget });
        location.hash = '#/';
      }, reducedMotion() ? 0 : 450);
    });
  }

  /* ---------- Tour ---------- */
  // Role-aware, multi-page guided tours. Student keeps the original LS_TOUR key
  // (defined above) so existing users are not re-toured; teacher/admin have their own keys.
  var LS_TOUR_TEACHER = 'scienceprep_tour_seen_teacher_v1';
  var LS_TOUR_ADMIN = 'scienceprep_tour_seen_admin_v1';
  // anchor may be a single selector or an array of fallback selectors (first visible wins).
  var TOUR_STEPS_STUDENT = [
    { route: '#/', anchor: ['.kpi', '.hero'], title: 'Welcome to SciencePrep', body: 'This is your home base. When you are signed in, the tiles here show questions answered, accuracy and topics completed, and point you to what to study next.' },
    { route: '#/courses', anchor: '.course-card', title: 'Pick your course', body: 'Courses are grouped by faculty. Open a course card to see the exact subjects for that programme.' },
    { route: '#/courses/software-engineering', anchor: '.step-item', title: 'Your course subjects', body: 'This stepper lists the subjects for Software Engineering in order. Pick a subject to open its topics.' },
    { route: '#/subjects/physics', anchor: '.row-item', title: 'Topics in Physics', body: 'Each row is a topic. Open one to watch its lesson film and then practise its questions.' },
    { route: '#/subjects/physics/topics/phy-motion', anchor: ['[data-player]', '[data-videoplayer]', '.player'], title: 'Watch the lesson', body: 'Press play to watch the lesson film for Motion and forces. You can seek, toggle captions and use the chapter lines below the player.' },
    { route: '#/subjects/physics/topics/phy-motion', anchor: 'fieldset.opt-set', prep: 'scrollPractice', title: 'Try a practice question', body: 'Below the lesson you can practise this topic straight away. Choose an answer to get instant feedback and an explanation.' },
    { route: '#/progress', anchor: '.donut-card', title: 'See your progress', body: 'Your progress page sums up what you have answered, your accuracy by subject and your recent activity, and suggests what to practise next.' },
    { route: '#/subjects/physics/mock', anchor: ['.mock-head', '.navigator'], title: 'Timed mock exam', body: 'When you feel ready, start a timed mock for a whole subject. Use the question navigator to move around and flag anything to revisit.' }
  ];
  var TOUR_STEPS_TEACHER = [
    { route: '#/admin', anchor: '.kpi', title: 'Staff overview', body: 'These tiles summarise the question bank and practice across all accounts, with quick links to drafts, the add-question form and the student view.' },
    { route: '#/admin/questions', anchor: '.admin-filters', title: 'Find questions in the bank', body: 'Search the bank and filter by subject, topic and status — draft, published or flagged — to find what you need to review.' },
    { route: '#/admin/questions', anchor: ['#bqBulk', '.q-row'], title: 'Review drafts, then publish', body: 'Drafts are waiting for review and are never shown to students. When drafts are in view, the bar above the list can publish them all, or publish a single question from its row.' },
    { route: '#/admin/questions', anchor: '#bqAdd', prep: 'openAddForm', title: 'Add a question', body: 'Open this form to write a question manually: choose a subject and topic, mark the correct option, add an explanation, then save it as a draft or publish it.' },
    { route: '#/', anchor: ['.kpi', '.hero'], title: 'Back to the student site', body: 'Use the header links — or Student view in the staff area — to see the app exactly as students do. Only published questions appear there.' }
  ];
  var TOUR_STEPS_ADMIN = [
    { route: '#/admin', anchor: '.kpi', title: 'Staff overview', body: 'These tiles summarise users, the question bank and practice across all accounts, with quick links to drafts, the add-question form and user management.' },
    { route: '#/admin/questions', anchor: '.admin-filters', title: 'Find questions in the bank', body: 'Search the bank and filter by subject, topic and status — draft, published or flagged — to find what you need to review.' },
    { route: '#/admin/questions', anchor: ['#bqBulk', '.q-row'], title: 'Review drafts, then publish', body: 'Drafts are waiting for review and are never shown to students. When drafts are in view, the bar above the list can publish them all, or publish a single question from its row.' },
    { route: '#/admin/questions', anchor: '#bqAdd', prep: 'openAddForm', title: 'Add a question', body: 'Open this form to write a question manually: choose a subject and topic, mark the correct option, add an explanation, then save it as a draft or publish it.' },
    { route: '#/admin/users', anchor: ['table.subject-table tbody tr', '.role-select', 'table.subject-table'], title: 'Manage users', body: 'Every account is listed here with its course and practice figures. The role dropdown in each row is how accounts become students, teachers or admins.' },
    { route: '#/admin/users', anchor: ['.role-select', 'table.subject-table'], title: 'Only admins manage roles', body: 'Only admins can change roles on this page — teachers and students cannot. You also cannot change your own role; the dropdown is disabled for your own row.' }
  ];
  var tourActive = false;
  var tourNavigating = false;
  var tourRole = 'student';
  var tourSteps = TOUR_STEPS_STUDENT;
  var tourIndex = -1;
  var tourSeq = 0;
  var tourWaitTimer = null;
  function tourKeyForRole(role) { return role === 'teacher' ? LS_TOUR_TEACHER : role === 'admin' ? LS_TOUR_ADMIN : LS_TOUR; }
  function tourRoleForUser() { if (user && user.role === 'teacher') return 'teacher'; if (user && (user.role === 'admin' || user.role === 'superadmin')) return 'admin'; return 'student'; }
  function tourSeenForRole(role) { return !!loadJSON(tourKeyForRole(role), false); }
  function markTourSeenForRole(role) { saveJSON(tourKeyForRole(role), true); }
  function tourStepsForRole(role) { return role === 'teacher' ? TOUR_STEPS_TEACHER : role === 'admin' ? TOUR_STEPS_ADMIN : TOUR_STEPS_STUDENT; }
  function tourPrep(name) {
    if (name === 'openAddForm') {
      var d = $('#bqAdd');
      if (d) { try { d.open = true; } catch (e) {} if (d.scrollIntoView) d.scrollIntoView({ behavior: 'auto', block: 'start' }); }
    } else if (name === 'scrollPractice') {
      var p = $('#practiceSection');
      if (p && p.scrollIntoView) p.scrollIntoView({ behavior: 'auto', block: 'start' });
    }
  }
  function tourResolveAnchor(step) {
    if (!step || !step.anchor) return null;
    var sels = Array.isArray(step.anchor) ? step.anchor : [step.anchor];
    for (var k = 0; k < sels.length; k++) {
      try {
        var el = $(sels[k]);
        if (el) { var b = el.getBoundingClientRect(); if (b && b.width > 0 && b.height > 0) return el; }
      } catch (e) { /* bad selector: fall through to the next fallback */ }
    }
    return null;
  }
  function clearTour() {
    var wasActive = tourActive;
    tourActive = false;
    tourNavigating = false;
    tourIndex = -1;
    tourSeq++;
    if (tourWaitTimer) { clearTimeout(tourWaitTimer); tourWaitTimer = null; }
    var r = $('#tourRoot'); if (r) r.innerHTML = '';
    if (wasActive) markTourSeenForRole(tourRole);
  }
  function tourNextStep() {
    if (!tourActive) return;
    if (tourIndex >= tourSteps.length - 1) clearTour(); else showTourStep(tourIndex + 1);
  }
  function tourPrevStep() {
    if (!tourActive || tourIndex <= 0) return;
    showTourStep(tourIndex - 1);
  }
  function onTourKeydown(e) {
    if (!tourActive) return;
    var t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    if (e.key === 'Escape') { e.preventDefault(); clearTour(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); tourNextStep(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); tourPrevStep(); }
  }
  document.addEventListener('keydown', onTourKeydown);
  function drawTourStep(i) {
    var root = $('#tourRoot'); if (!root) return;
    var step = tourSteps[i];
    if (!step) { clearTour(); return; }
    var el = tourResolveAnchor(step);
    if (step.anchor && !el && window.console && console.warn) console.warn('SciencePrep tour: anchor not found, showing card without ring:', step.anchor, 'on', step.route || location.hash);
    if (el) {
      var b0 = el.getBoundingClientRect();
      if ((b0.bottom <= 0 || b0.top >= window.innerHeight) && el.scrollIntoView) el.scrollIntoView({ behavior: 'auto', block: 'center' });
    }
    var rect = null;
    if (el) { var b = el.getBoundingClientRect(); if (b && b.width > 0 && b.height > 0) rect = { x: b.left, y: b.top, w: b.width, h: b.height }; }
    var pad = 10;
    var top = rect ? Math.max(8, rect.y - pad) : 0;
    var left = rect ? Math.max(8, rect.x - pad) : 0;
    var holeW = rect ? rect.w + pad * 2 : window.innerWidth;
    var holeH = rect ? rect.h + pad * 2 : 0;
    var below = !rect || top < 320;
    var dims = '';
    if (rect) {
      dims += '<div class="tour-dim" style="top:0;left:0;right:0;height:' + top + 'px"></div>';
      dims += '<div class="tour-dim" style="top:' + (top + holeH) + 'px;left:0;right:0;bottom:0"></div>';
      dims += '<div class="tour-dim" style="top:' + top + 'px;left:0;width:' + left + 'px;height:' + holeH + 'px"></div>';
      dims += '<div class="tour-dim" style="top:' + top + 'px;right:0;width:' + Math.max(0, window.innerWidth - left - holeW) + 'px;height:' + holeH + 'px"></div>';
      dims += '<div class="tour-ring" style="top:' + top + 'px;left:' + left + 'px;width:' + holeW + 'px;height:' + holeH + 'px"></div>';
    } else {
      dims = '<div class="tour-dim" style="inset:0"></div>';
    }
    var cardStyle;
    if (!rect) cardStyle = 'top:50%;transform:translate(-50%,-50%)';
    else if (below && top + holeH + 16 < window.innerHeight - 180) cardStyle = 'top:' + (top + holeH + 16) + 'px';
    else if (below) cardStyle = 'bottom:16px';
    else cardStyle = 'bottom:96px';
    var cards = '<div class="tour-card" style="' + cardStyle + '">' +
      '<span class="small" style="font-weight:700;color:var(--muted)">Quick tour, ' + (i + 1) + ' of ' + tourSteps.length + '</span>' +
      '<h3>' + esc(step.title) + '</h3><p>' + esc(step.body) + '</p>' +
      '<div class="tour-dots">' + tourSteps.map(function (_, j) { return '<i class="' + (j === i ? 'on' : '') + '"></i>'; }).join('') + '</div>' +
      '<div class="tour-actions"><button class="btn btn-ghost btn-sm" type="button" id="tourSkip">Skip tour</button><span style="display:flex;gap:8px">' +
      (i > 0 ? '<button class="btn btn-ghost btn-sm" type="button" id="tourBack">Back</button>' : '') +
      '<button class="btn btn-primary btn-sm" type="button" id="tourNext">' + (i === tourSteps.length - 1 ? "Let's go" : 'Next') + '</button></span></div></div>';
    root.innerHTML = dims + cards;
    var skip = $('#tourSkip'); if (skip) skip.addEventListener('click', clearTour);
    var back = $('#tourBack'); if (back) back.addEventListener('click', function () { showTourStep(i - 1); });
    var next = $('#tourNext'); if (next) next.addEventListener('click', function () {
      if (i === tourSteps.length - 1) clearTour(); else showTourStep(i + 1);
    });
  }
  function showTourStep(i) {
    var step = tourSteps[i];
    if (!step) { clearTour(); return; }
    tourActive = true;
    tourIndex = i;
    var mySeq = ++tourSeq;
    if (tourWaitTimer) { clearTimeout(tourWaitTimer); tourWaitTimer = null; }
    var doDraw = function () {
      if (mySeq !== tourSeq || !tourActive) return;
      tourNavigating = false;
      drawTourStep(i);
    };
    var currentHash = location.hash || '#/';
    var needNav = !!step.route && currentHash !== step.route;
    if (needNav) {
      // Tour-driven navigation: route() must not clear the tour while this is in flight.
      tourNavigating = true;
      var root0 = $('#tourRoot'); if (root0) root0.innerHTML = '';
      location.hash = step.route;
      var started = Date.now();
      var prepped = false;
      var attemptNav = function () {
        if (mySeq !== tourSeq || !tourActive) return;
        if (!prepped) { if (step.prep) tourPrep(step.prep); prepped = true; }
        var el = tourResolveAnchor(step);
        if (el || !step.anchor || Date.now() - started > 1800) doDraw();
        else tourWaitTimer = setTimeout(attemptNav, 120);
      };
      tourWaitTimer = setTimeout(attemptNav, 600);
      return;
    }
    if (step.prep) tourPrep(step.prep);
    if (!step.anchor || tourResolveAnchor(step)) { doDraw(); return; }
    // Same page but content may still be loading (e.g. the question bank): poll briefly, then fall back to a centred card.
    var started2 = Date.now();
    var attemptSame = function () {
      if (mySeq !== tourSeq || !tourActive) return;
      var el = tourResolveAnchor(step);
      if (el || Date.now() - started2 > 1800) doDraw();
      else tourWaitTimer = setTimeout(attemptSame, 120);
    };
    tourWaitTimer = setTimeout(attemptSame, 150);
  }
  function startTour() {
    tourRole = tourRoleForUser();
    tourSteps = tourStepsForRole(tourRole);
    tourActive = true;
    showTourStep(0);
  }

  /* ---------- Admin / teacher (ExamPrep-style, upgraded) ---------- */
  var BQ = { all: [], filtered: [], shown: 25 };
  var AU = { all: [] };
  function subjectName(id) { var s = DATA.subjects[id]; return s ? s.name : id; }
  function topicName(sid, tid) {
    var s = DATA.subjects[sid]; if (!s) return tid;
    var t = (s.topics || []).filter(function (x) { return x.id === tid; })[0];
    return t ? t.name : tid;
  }
  function statusTag(st) {
    st = st || 'published';
    if (st === 'published') return '<span class="tag ok">Published</span>';
    if (st === 'flagged') return '<span class="tag flagged">Flagged</span>';
    return '<span class="tag alt">Draft</span>';
  }
  function guardStaff() {
    if (studentModeOn()) {
      if (location.hash !== '#/' && location.hash !== '#' && location.hash !== '') location.hash = '#/';
      return false;
    }
    if (!apiMode) {
      render(notice('err', 'The backend is not connected right now, so the admin screens are unavailable.') + '<p><a class="btn btn-primary" href="#/">Back home</a></p>', 'home');
      return false;
    }
    if (!user) { location.hash = '#/login?next=' + encodeURIComponent(location.hash || '#/admin'); return false; }
    if (user.role !== 'admin' && user.role !== 'teacher' && user.role !== 'superadmin') {
      render(adminShell('', '<div class="empty-state">' + ICON.lock.replace('<svg', '<svg width="34" height="34"') + '<h3>Admin access only</h3><p>This area is for SciencePrep teachers and admins. Your student account can keep learning on the home page.</p><p class="actions" style="justify-content:center"><a class="btn btn-primary" href="#/">Back to learning</a></p></div>'), 'home');
      return false;
    }
    return true;
  }
  function adminShell(active, mainHtml) {
    var links = [['overview', '#/admin', 'Overview'], ['questions', '#/admin/questions', 'Question bank'], ['lessons', '#/admin/lessons', 'Lessons'], ['review', '#/admin/review', 'Review papers'], ['classes', '#/admin/classes', 'Classes'], ['reports', '#/admin/reports', 'Reports'], ['chats', '#/admin/chats', 'Chats']];
    if (user && (user.role === 'admin' || user.role === 'superadmin')) links.push(['users', '#/admin/users', 'Users']);
    var side = links.map(function (l) {
      return '<a class="side-link" href="' + l[1] + '"' + (l[0] === active ? ' aria-current="page"' : '') + '>' + l[2] + '</a>';
    }).join('') + '<div class="side-sep"></div>' +
      ((isStaffUser() && !studentModeOn()) ? '<button type="button" class="side-link stu-side-btn" data-student-mode>Student mode</button>' : '') +
      '<a class="side-link" href="#/">Back to student site</a>';
    return '<div class="admin-layout"><aside class="admin-side" aria-label="Admin">' + side + '</aside><div class="admin-main">' + mainHtml + '</div></div>';
  }
  function adminHead(title, sub) {
    var initials = (user.name || 'A').split(/\s+/).map(function (w) { return w[0] || ''; }).slice(0, 2).join('').toUpperCase();
    return '<div class="admin-head"><span class="avatar" aria-hidden="true">' + esc(initials) + '</span><div><h1 style="margin:0;font-size:1.55rem">' + esc(title) + '</h1><p class="muted" style="margin:0">' + esc(sub) + '</p></div></div>';
  }
  function viewAdmin() {
    if (!guardStaff()) return;
    var first = (user.name || 'there').split(' ')[0];
    var head = adminHead('Hello, ' + first, (user.role === 'superadmin' ? 'Super admin' : user.role === 'admin' ? 'Admin' : 'Teacher') + ' · Here is what is happening today');
    render(adminShell('overview', head + '<div id="adminBody"><div class="load-note" role="status"><span><span class="spinner-note" aria-hidden="true"></span>Loading dashboard…</span></div></div>'), 'admin');
    apiFetch('/api/admin/stats').then(function (st) {
      var b = $('#adminBody'); if (b) b.innerHTML = dashboardHTML(st);
    }).catch(function (err) {
      var b = $('#adminBody');
      if (b) b.innerHTML = notice('err', 'Could not load the dashboard: ' + esc(err.message || 'error')) + '<p><button class="btn btn-primary btn-sm" type="button" id="adminRetry">Retry</button></p>';
      var r = $('#adminRetry'); if (r) r.addEventListener('click', viewAdmin);
    });
  }
  function dashboardHTML(st) {
    var u = st.users, qq = st.questions;
    function kpi(icon, tint, value, label, sub) {
      return '<div class="kpi"><span class="kpi-icon ' + tint + '">' + icon + '</span><div class="v">' + value + '</div><div class="l">' + label + '</div>' + (sub ? '<div class="small muted">' + sub + '</div>' : '') + '</div>';
    }
    var tiles = '<a class="quick-tile" href="#/admin/questions?status=draft"><span class="kpi-icon tint-amber">' + ICON.flag + '</span><strong>Review drafts</strong><span>' + qq.draft + ' questions waiting for review</span></a>' +
      '<a class="quick-tile" href="#/admin/questions?add=1"><span class="kpi-icon tint-mint">' + ICON.spark + '</span><strong>Add a question</strong><span>Write one manually into the bank</span></a>' +
      ((user.role === 'admin' || user.role === 'superadmin') ? '<a class="quick-tile" href="#/admin/users"><span class="kpi-icon tint-mint">' + ICON.users + '</span><strong>Manage users</strong><span>Roles and student performance</span></a>' : '') +
      '<a class="quick-tile" href="#/"><span class="kpi-icon tint-amber">' + ICON.book + '</span><strong>Student view</strong><span>See the app as students do</span></a>';
    var bars = '<div class="donut-card"><h3 style="margin-bottom:4px">Questions by subject</h3><p class="small muted" style="margin:0 0 14px">Published share of each subject bank</p>' +
      Object.keys(DATA.subjects).map(function (sid) {
        var c = (qq.bySubject || {})[sid] || { published: 0, draft: 0, flagged: 0, total: 0 };
        var pct = c.total ? Math.round(c.published / c.total * 100) : 0;
        return '<div class="sbar-row"><span style="font-weight:600">' + esc(subjectName(sid)) + '</span>' + progressBar(pct, false, subjectName(sid) + ' published share') +
          '<span class="mono small">' + c.published + '/' + c.total + (c.draft ? ' · ' + c.draft + ' draft' : '') + '</span></div>';
      }).join('') + '</div>';
    var maxA = 1;
    (st.activityByDay || []).forEach(function (d) { if (d.count > maxA) maxA = d.count; });
    var actBars = '<div class="chart-card"><h3 style="margin-bottom:2px">Practice activity</h3><p class="small muted" style="margin:0">Answers per day, last 7 days, all accounts</p><div class="bars7" role="img" aria-label="Practice attempts per day, last 7 days">' +
      (st.activityByDay || []).map(function (d, i) {
        var dt = new Date(d.date + 'T12:00:00');
        var h = Math.max(4, Math.round(d.count / maxA * 100));
        var today = i === (st.activityByDay.length - 1);
        return '<div class="bar7' + (today ? ' today' : '') + '"><span class="small mono" style="color:var(--muted)">' + (d.count || '') + '</span><div class="col" style="height:' + h + '%"></div><span class="dl">' + 'SMTWTFS'[dt.getDay()] + dt.getDate() + '</span></div>';
      }).join('') + '</div></div>';
    var recent = [];
    (st.recentQuestions || []).forEach(function (q) {
      recent.push({ at: q.createdAt, icon: ICON.book, tint: 'tint-mint', text: 'New question (' + (q.status || 'draft') + '): ' + q.q, sub: subjectName(q.subjectId) });
    });
    (st.recentUsers || []).forEach(function (usr) {
      recent.push({ at: usr.createdAt, icon: ICON.users, tint: 'tint-amber', text: 'New user: ' + usr.name, sub: usr.role + ' · ' + (usr.email || '') });
    });
    recent.sort(function (a, b) { return String(b.at || '').localeCompare(String(a.at || '')); });
    recent = recent.slice(0, 6);
    var recentHtml = '<div class="donut-card" style="margin-top:16px"><h3 style="margin-bottom:6px">Recent activity</h3>' +
      (recent.length ? recent.map(function (r2) {
        var when = '';
        if (r2.at) { var d2 = new Date(r2.at); if (!isNaN(d2)) when = d2.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); }
        return '<div class="activity-item"><span class="act-ico ' + r2.tint + '">' + r2.icon + '</span><span style="flex:1;min-width:0"><strong style="display:block" class="clamp2">' + esc(r2.text) + '</strong><span class="small muted">' + esc(r2.sub) + (when ? ' · ' + when : '') + '</span></span></div>';
      }).join('') : '<p class="muted">No recent activity yet. New questions and sign-ups will appear here.</p>') + '</div>';
    return '<div class="kpis">' +
      kpi(ICON.users, 'tint-mint', u.students, 'Students', u.teachers + ' teachers · ' + u.admins + ' admins') +
      kpi(ICON.book, 'tint-amber', qq.published, 'Questions published', qq.draft + ' drafts waiting') +
      kpi(ICON.flag, 'tint-mint', qq.flagged, 'Flagged questions', 'Needs a second look') +
      kpi(ICON.spark, 'tint-amber', st.attempts || 0, 'Practice attempts', 'Across all accounts') +
      '</div>' +
      '<div class="quick-grid">' + tiles + '</div>' +
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(340px,100%),1fr));gap:16px;align-items:start">' + bars + actBars + '</div>' +
      recentHtml;
  }
  function fillTopicSelect(sel, subjectId, selected) {
    if (!sel) return;
    var topics = subjectId && DATA.subjects[subjectId] ? DATA.subjects[subjectId].topics : [];
    sel.innerHTML = '<option value="all">All topics</option>' + topics.map(function (t) {
      return '<option value="' + esc(t.id) + '"' + (t.id === selected ? ' selected' : '') + '>' + esc(t.name) + '</option>';
    }).join('');
  }
  function bankRowHTML(q) {
    var st = q.status || 'published';
    var actions = '';
    if (st !== 'published') actions += '<button type="button" class="btn btn-primary btn-sm" data-act="publish">Publish</button>';
    if (st === 'published') actions += '<button type="button" class="btn btn-ghost btn-sm" data-act="draft">Unpublish</button>';
    if (st !== 'flagged') actions += '<button type="button" class="btn btn-ghost btn-sm" data-act="flag">Flag</button>';
    actions += '<button type="button" class="btn btn-danger-ghost btn-sm" data-act="delete">Delete</button>';
    var correctText = (q.options || [])[q.answer] || '';
    return '<div class="q-row" data-qid="' + esc(q.id) + '">' +
      '<div style="display:flex;gap:10px;justify-content:space-between;align-items:flex-start"><p class="q-stem clamp2" style="margin:0;flex:1">' + esc(q.q) + '</p>' + statusTag(st) + '</div>' +
      '<p class="small muted" style="margin:6px 0 0">Correct: <strong>' + 'ABCD'[q.answer] + '. ' + esc(correctText) + '</strong></p>' +
      '<p style="display:flex;gap:6px;flex-wrap:wrap;margin:10px 0 0"><span class="tag">' + esc(subjectName(q.subjectId)) + '</span><span class="tag">' + esc(topicName(q.subjectId, q.topicId)) + '</span>' +
      (q.difficulty ? '<span class="tag alt">' + esc(q.difficulty) + '</span>' : '') + (q.yearTag ? '<span class="tag">' + esc(q.yearTag) + '</span>' : '') +
      (q.source ? '<span class="chip">' + esc(q.source) + '</span>' : '') + '</p>' +
      '<div class="actions" style="margin-top:12px">' + actions + '</div></div>';
  }
  function viewAdminQuestions(qs) {
    if (!guardStaff()) return;
    var initStatus = qs.get('status') || 'all';
    var subjectOpts = '<option value="all">All subjects</option>' + Object.keys(DATA.subjects).map(function (sid) {
      return '<option value="' + sid + '">' + esc(DATA.subjects[sid].name) + '</option>';
    }).join('');
    var formTopicOpts = '';
    var html = adminHead('Question bank', 'Review drafts, publish, flag or delete questions. Drafts are never shown to students.') +
      '<details class="q-row" id="bqAdd" style="margin-bottom:18px"' + (qs.get('add') === '1' ? ' open' : '') + '><summary style="cursor:pointer;font-weight:700;color:var(--green);font-family:var(--font-head)">Add a question manually</summary>' +
      '<form id="bqForm" novalidate style="margin-top:16px"><div id="bqFormMsg"></div>' +
      '<div class="qform-grid">' +
      '<div class="field"><label class="flabel" for="bqFSubject">Subject</label><select class="text-input" id="bqFSubject" required>' + subjectOpts.replace('<option value="all">All subjects</option>', '') + '</select></div>' +
      '<div class="field"><label class="flabel" for="bqFTopic">Topic</label><select class="text-input" id="bqFTopic" required></select></div>' +
      '</div>' +
      '<div class="field"><label class="flabel" for="bqFQuestion">Question</label><textarea class="text-input" id="bqFQuestion" rows="3" required placeholder="Type the question stem"></textarea></div>' +
      [0, 1, 2, 3].map(function (i) {
        return '<div class="opt-line"><label><input type="radio" name="bqCorrect" value="' + i + '"' + (i === 0 ? ' checked' : '') + '> Correct</label><input class="text-input" id="bqOpt' + i + '" placeholder="Option ' + 'ABCD'[i] + '" required></div>';
      }).join('') +
      '<div class="field"><label class="flabel" for="bqFExpl">Explanation</label><textarea class="text-input" id="bqFExpl" rows="3" placeholder="Why the correct answer is right"></textarea></div>' +
      '<div class="ai-refine-panel" id="bqAiPanel"><div class="ai-refine-head"><div><h3>AI refine suggestions</h3><p class="muted small" style="margin:4px 0 0">Check the wording, options and answer key with AI before saving. Suggestions never save automatically — apply only what you agree with.</p></div><button type="button" class="btn btn-ghost btn-sm" id="bqAiBtn">' + ICON.spark + ' Refine with AI</button></div><div id="bqAiOut" aria-live="polite"></div></div>' +
      '<div class="qform-grid">' +
      '<div class="field"><label class="flabel" for="bqFYear">Year tag</label><input class="text-input" id="bqFYear" placeholder="e.g. 2025 or Authored"></div>' +
      '<div class="field"><label class="flabel" for="bqFDiff">Difficulty</label><select class="text-input" id="bqFDiff"><option>Easy</option><option selected>Medium</option><option>Hard</option></select></div>' +
      '<div class="field"><label class="flabel" for="bqFSource">Source</label><input class="text-input" id="bqFSource" placeholder="Manual entry"></div>' +
      '<div class="field"><label class="flabel" for="bqFStatus">Save as</label><select class="text-input" id="bqFStatus"><option value="draft">Draft (review first)</option><option value="published">Published (visible now)</option></select></div>' +
      '</div>' +
      '<button type="submit" class="btn btn-primary" id="bqSubmit">Add question</button>' +
      '</form></details>' +
      '<div class="admin-filters">' +
      '<div class="field"><label class="flabel" for="bqSearch">Search questions</label><input class="text-input" id="bqSearch" type="search" placeholder="Search wording…"></div>' +
      '<div class="field"><label class="flabel" for="bqSubject">Subject</label><select class="text-input" id="bqSubject">' + subjectOpts + '</select></div>' +
      '<div class="field"><label class="flabel" for="bqTopic">Topic</label><select class="text-input" id="bqTopic"><option value="all">All topics</option></select></div>' +
      '<div class="field"><label class="flabel" for="bqStatus">Status</label><select class="text-input" id="bqStatus"><option value="all">All statuses</option><option value="draft"' + (initStatus === 'draft' ? ' selected' : '') + '>Draft</option><option value="published"' + (initStatus === 'published' ? ' selected' : '') + '>Published</option><option value="flagged"' + (initStatus === 'flagged' ? ' selected' : '') + '>Flagged</option></select></div>' +
      '</div>' +
      '<div id="bqBulk" class="notice warn" hidden style="align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px"><span id="bqBulkText"></span><span style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn btn-primary btn-sm" id="bqPublishAll">Publish all drafts in view</button><button type="button" class="btn btn-danger-ghost btn-sm" id="bqUnpublishAll" hidden>Unpublish all published in view</button></span></div>' +
      '<p class="muted small" id="bqCount"></p>' +
      '<div id="bqList" class="list"><div class="load-note" role="status"><span><span class="spinner-note" aria-hidden="true"></span>Loading question bank…</span></div></div>' +
      '<p style="text-align:center;margin-top:16px"><button type="button" class="btn btn-ghost" id="bqMore" hidden>Show more</button></p>';
    html += '<dialog class="confirm" id="bqFlagDlg" aria-labelledby="bqFlagTitle"><h2 id="bqFlagTitle">Flag this question</h2><p class="muted">Tell the team why this question needs attention. Students will no longer see it once flagged.</p><div class="field"><label class="flabel" for="bqFlagReason">Flag reason</label><textarea class="text-input" id="bqFlagReason" rows="3" placeholder="e.g. Answer key looks wrong — option C should be correct"></textarea></div><div class="actions" style="justify-content:flex-end"><button type="button" class="btn btn-ghost btn-sm" data-bq-close>Cancel</button><button type="button" class="btn btn-danger-ghost btn-sm" id="bqFlagSend">Flag question</button></div></dialog>' +
      '<dialog class="confirm bq-detail" id="bqDetailDlg" aria-labelledby="bqDetailTitle"><h2 id="bqDetailTitle">Question details</h2><div id="bqDetailBody"></div></dialog>';
    render(adminShell('questions', html), 'admin');

    var listEl = $('#bqList'), countEl = $('#bqCount'), moreBtn = $('#bqMore'), bulkEl = $('#bqBulk'), bulkText = $('#bqBulkText');
    function baseFiltered() {
      var qq = ($('#bqSearch').value || '').trim().toLowerCase();
      var ssid = $('#bqSubject').value, stid = $('#bqTopic').value;
      return BQ.all.filter(function (x) {
        if (ssid !== 'all' && x.subjectId !== ssid) return false;
        if (stid !== 'all' && x.topicId !== stid) return false;
        if (qq && (x.q || '').toLowerCase().indexOf(qq) === -1) return false;
        return true;
      });
    }
    function renderRows() {
      var slice = BQ.filtered.slice(0, BQ.shown);
      listEl.innerHTML = slice.length ? slice.map(bankRowHTML).join('') :
        '<div class="empty-state"><h3>No questions match</h3><p>Try a different search or filter, or add a new question above.</p></div>';
      moreBtn.hidden = BQ.shown >= BQ.filtered.length;
      countEl.textContent = BQ.filtered.length + ' of ' + BQ.all.length + ' questions shown';
      var baseF = baseFiltered();
      var drafts = baseF.filter(function (q) { return (q.status || 'published') === 'draft'; });
      var pubs = baseF.filter(function (q) { return (q.status || 'published') === 'published'; });
      bulkEl.hidden = !drafts.length && !pubs.length;
      if (drafts.length || pubs.length) bulkText.textContent = drafts.length + ' draft(s) waiting · ' + pubs.length + ' published in this view.';
      var pb2 = $('#bqPublishAll'), ub2 = $('#bqUnpublishAll');
      if (pb2) pb2.hidden = !drafts.length;
      if (ub2) ub2.hidden = !pubs.length;
    }
    function applyFilters() {
      var q = $('#bqSearch').value.trim().toLowerCase();
      var sid = $('#bqSubject').value, tid = $('#bqTopic').value, st = $('#bqStatus').value;
      BQ.filtered = BQ.all.filter(function (x) {
        var xs = x.status || 'published';
        if (st !== 'all' && xs !== st) return false;
        if (sid !== 'all' && x.subjectId !== sid) return false;
        if (tid !== 'all' && x.topicId !== tid) return false;
        if (q && (x.q || '').toLowerCase().indexOf(q) === -1) return false;
        return true;
      });
      BQ.shown = 25;
      renderRows();
    }
    function loadBank() {
      listEl.innerHTML = '<div class="load-note" role="status"><span><span class="spinner-note" aria-hidden="true"></span>Loading question bank…</span></div>';
      return apiFetch('/api/admin/questions').then(function (r) {
        BQ.all = r.questions || [];
        applyFilters();
      }).catch(function (err) {
        listEl.innerHTML = notice('err', 'Could not load the question bank: ' + esc(err.message || 'error'));
      });
    }
    fillTopicSelect($('#bqTopic'), 'all', 'all');
    fillTopicSelect($('#bqFTopic'), $('#bqFSubject').value, '');
    $('#bqSubject').addEventListener('change', function () {
      fillTopicSelect($('#bqTopic'), this.value, 'all');
      applyFilters();
    });
    $('#bqTopic').addEventListener('change', applyFilters);
    $('#bqStatus').addEventListener('change', applyFilters);
    $('#bqSearch').addEventListener('input', applyFilters);
    moreBtn.addEventListener('click', function () { BQ.shown += 25; renderRows(); });
    $('#bqPublishAll').addEventListener('click', async function () {
      var drafts = baseFiltered().filter(function (q) { return (q.status || 'published') === 'draft'; });
      if (!drafts.length) return;
      var btn = this; btn.disabled = true;
      for (var i = 0; i < drafts.length; i++) {
        btn.textContent = 'Publishing ' + (i + 1) + '/' + drafts.length + '…';
        try {
          await apiFetch('/api/admin/questions/' + encodeURIComponent(drafts[i].id), { method: 'PATCH', body: { status: 'published' } });
          drafts[i].status = 'published';
        } catch (e) { /* keep going, row stays draft */ }
      }
      btn.disabled = false; btn.textContent = 'Publish all drafts in view';
      applyFilters();
    });
    var unpubBtn = $('#bqUnpublishAll');
    if (unpubBtn) unpubBtn.addEventListener('click', async function () {
      var pubs2 = baseFiltered().filter(function (q) { return (q.status || 'published') === 'published'; });
      if (!pubs2.length) return;
      unpubBtn.disabled = true;
      for (var i = 0; i < pubs2.length; i++) {
        unpubBtn.textContent = 'Unpublishing ' + (i + 1) + '/' + pubs2.length + '…';
        try {
          await apiFetch('/api/admin/questions/' + encodeURIComponent(pubs2[i].id), { method: 'PATCH', body: { status: 'draft' } });
          pubs2[i].status = 'draft';
        } catch (e) { /* keep going */ }
      }
      unpubBtn.disabled = false;
      unpubBtn.textContent = 'Unpublish all published in view';
      applyFilters();
    });
    listEl.addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-act]');
      if (!btn) {
        var stemEl = ev.target.closest ? ev.target.closest('.q-stem') : null;
        if (stemEl) {
          var row0 = stemEl.closest('[data-qid]');
          var item0 = row0 ? BQ.all.filter(function (x) { return x.id === row0.getAttribute('data-qid'); })[0] : null;
          if (item0) openBankDetail(item0);
        }
        return;
      }
      var row = btn.closest('[data-qid]');
      var id = row.getAttribute('data-qid');
      var act = btn.getAttribute('data-act');
      var item = BQ.all.filter(function (x) { return x.id === id; })[0];
      if (!item) return;
      if (act === 'flag') {
        flagTargetId = id;
        var fr = $('#bqFlagReason'); if (fr) fr.value = item.flagReason || '';
        var fd0 = $('#bqFlagDlg'); if (fd0 && fd0.showModal) fd0.showModal();
        return;
      }
      if (act === 'delete') {
        if (!btn.dataset.armed) {
          btn.dataset.armed = '1'; btn.textContent = 'Click again to delete'; btn.classList.add('armed');
          setTimeout(function () { if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = 'Delete'; btn.classList.remove('armed'); } }, 3000);
          return;
        }
        btn.disabled = true;
        apiFetch('/api/admin/questions/' + encodeURIComponent(id), { method: 'DELETE' })
          .then(function () { BQ.all = BQ.all.filter(function (x) { return x.id !== id; }); applyFilters(); })
          .catch(function () { btn.disabled = false; });
        return;
      }
      var st = act === 'publish' ? 'published' : act === 'draft' ? 'draft' : 'flagged';
      btn.disabled = true;
      apiFetch('/api/admin/questions/' + encodeURIComponent(id), { method: 'PATCH', body: { status: st } })
        .then(function () { item.status = st; applyFilters(); })
        .catch(function () { btn.disabled = false; });
    });
    $('#bqFSubject').addEventListener('change', function () { fillTopicSelect($('#bqFTopic'), this.value, ''); });
    $('#bqForm').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var msg = $('#bqFormMsg');
      var subjectId = $('#bqFSubject').value, topicId = $('#bqFTopic').value;
      var question = $('#bqFQuestion').value.trim();
      var options = [0, 1, 2, 3].map(function (i) { return $('#bqOpt' + i).value.trim(); });
      var correctEl = document.querySelector('input[name="bqCorrect"]:checked');
      function fail(t) { msg.innerHTML = notice('err', t); }
      if (!subjectId || topicId === 'all' || !topicId) return fail('Choose a subject and a topic.');
      if (!question) return fail('Type the question first.');
      if (options.some(function (o) { return !o; })) return fail('Fill in all four options.');
      if (!correctEl) return fail('Mark which option is correct.');
      var btn = $('#bqSubmit');
      btn.disabled = true; btn.innerHTML = '<span class="spinner" aria-hidden="true"></span>Adding…';
      apiFetch('/api/admin/questions', {
        method: 'POST',
        body: {
          subjectId: subjectId, topicId: topicId, q: question, options: options,
          answer: parseInt(correctEl.value, 10), explanation: $('#bqFExpl').value.trim(),
          yearTag: $('#bqFYear').value.trim(), difficulty: $('#bqFDiff').value,
          source: $('#bqFSource').value.trim() || 'Manual entry', status: $('#bqFStatus').value
        }
      }).then(function (r) {
        btn.disabled = false; btn.textContent = 'Add question';
        msg.innerHTML = notice('ok', 'Question added as <strong>' + esc((r.question && r.question.status) || 'draft') + '</strong>. It is in the bank below.');
        var aiOut0 = $('#bqAiOut'); if (aiOut0) aiOut0.innerHTML = ''; aiSuggestion = null;
        $('#bqFQuestion').value = ''; $('#bqFExpl').value = '';
        [0, 1, 2, 3].forEach(function (i) { $('#bqOpt' + i).value = ''; });
        loadBank();
      }).catch(function (err) {
        btn.disabled = false; btn.textContent = 'Add question';
        fail('Could not add the question: ' + esc(err.message || 'error'));
      });
    });
    /* ---------- AI refine suggestions (manual add form) ---------- */
    var aiSuggestion = null;
    function aiCollect() {
      var correctEl = document.querySelector('input[name="bqCorrect"]:checked');
      return {
        subjectId: $('#bqFSubject').value, topicId: $('#bqFTopic').value,
        difficulty: $('#bqFDiff').value,
        q: $('#bqFQuestion').value.trim(),
        options: [0, 1, 2, 3].map(function (i) { return $('#bqOpt' + i).value.trim(); }),
        answer: correctEl ? parseInt(correctEl.value, 10) : null,
        explanation: $('#bqFExpl').value.trim()
      };
    }
    function aiSetCorrect(idx) {
      var radio = document.querySelector('input[name="bqCorrect"][value="' + idx + '"]');
      if (radio) { radio.checked = true; }
    }
    function aiRender(r) {
      var sug = r.suggestion || {};
      aiSuggestion = sug;
      var out = $('#bqAiOut');
      if (!out) return;
      var current = aiCollect();
      var scoreChip = sug.qualityScore != null ? '<span class="tag ' + (sug.qualityScore >= 75 ? 'ok' : sug.qualityScore >= 45 ? 'warn' : 'flagged') + '">Quality of your draft: ' + sug.qualityScore + '/100</span>' : '';
      var keyDiffers = sug.suggestedAnswer != null && current.answer != null && sug.suggestedAnswer !== current.answer;
      var keyNote = keyDiffers ? '<div class="notice warn" style="margin:10px 0"><span><strong>Answer key check:</strong> AI suggests the correct answer is <strong>' + 'ABCD'[sug.suggestedAnswer] + '</strong>, not <strong>' + 'ABCD'[current.answer] + '</strong>. Double-check before applying.</span></div>' : '';
      var issuesHtml = (sug.issues && sug.issues.length)
        ? '<div class="notice warn" style="margin:10px 0"><span><strong>Worth fixing:</strong><ul class="ai-list">' + sug.issues.map(function (s2) { return '<li>' + esc(s2) + '</li>'; }).join('') + '</ul></span></div>'
        : '<p class="small muted" style="margin:10px 0">No issues flagged by AI.</p>';
      var imprHtml = (sug.improvements && sug.improvements.length)
        ? '<p class="small" style="margin:10px 0 4px"><strong>What the refined version changes:</strong></p><ul class="ai-list small muted">' + sug.improvements.map(function (s2) { return '<li>' + esc(s2) + '</li>'; }).join('') + '</ul>'
        : '';
      var optsHtml = (sug.refinedOptions || []).map(function (o, i) {
        return '<div class="opt-line" style="align-items:flex-start"><span class="tag ' + (i === sug.suggestedAnswer ? 'ok' : '') + '">' + 'ABCD'[i] + '</span><span style="flex:1">' + esc(o) + (i === sug.suggestedAnswer ? ' <strong>(suggested correct)</strong>' : '') + '</span></div>';
      }).join('');
      out.innerHTML = '<div style="margin-top:12px"><p style="display:flex;gap:6px;flex-wrap:wrap;margin:0 0 6px">' + scoreChip + '<span class="chip">AI suggestion — review before applying</span></p>' +
        (sug.summary ? '<p class="small" style="margin:0 0 8px">' + esc(sug.summary) + '</p>' : '') +
        '<div class="card" style="margin:0 0 10px"><p class="q-stem">' + esc(sug.refinedQuestion || '') + '</p>' + optsHtml +
        (sug.refinedExplanation ? '<p class="small muted" style="margin:8px 0 0"><strong>Explanation:</strong> ' + esc(sug.refinedExplanation) + '</p>' : '') + '</div>' +
        keyNote + issuesHtml + imprHtml +
        '<div class="actions" style="margin-top:12px;flex-wrap:wrap">' +
        '<button type="button" class="btn btn-primary btn-sm" id="bqAiApplyAll">Apply refined question, options &amp; answer</button>' +
        (keyDiffers ? '<button type="button" class="btn btn-ghost btn-sm" id="bqAiApplyKey">Use AI-suggested correct answer only</button>' : '') +
        '<button type="button" class="btn btn-ghost btn-sm" id="bqAiApplyExpl">Use refined explanation only</button>' +
        '<button type="button" class="btn btn-quiet btn-sm" id="bqAiDismiss">Dismiss suggestions</button></div></div>';
      var applyAll = $('#bqAiApplyAll');
      if (applyAll) applyAll.addEventListener('click', function () {
        if (sug.refinedQuestion) $('#bqFQuestion').value = sug.refinedQuestion;
        (sug.refinedOptions || []).forEach(function (o, i) { var el = $('#bqOpt' + i); if (el) el.value = o; });
        if (sug.suggestedAnswer != null) aiSetCorrect(sug.suggestedAnswer);
        if (sug.refinedExplanation) $('#bqFExpl').value = sug.refinedExplanation;
        out.innerHTML = notice('ok', 'Refined wording applied to the form. Review it, then save as draft or publish.');
      });
      var applyKey = $('#bqAiApplyKey');
      if (applyKey) applyKey.addEventListener('click', function () {
        if (sug.suggestedAnswer != null) aiSetCorrect(sug.suggestedAnswer);
        out.innerHTML = notice('ok', 'Correct answer set to the AI suggestion. Review the form before saving.');
      });
      var applyExpl = $('#bqAiApplyExpl');
      if (applyExpl) applyExpl.addEventListener('click', function () {
        if (sug.refinedExplanation) $('#bqFExpl').value = sug.refinedExplanation;
        out.innerHTML = notice('ok', 'Refined explanation applied to the form.');
      });
      var dismissBtn = $('#bqAiDismiss');
      if (dismissBtn) dismissBtn.addEventListener('click', function () { aiSuggestion = null; out.innerHTML = ''; });
    }
    var aiBtn = $('#bqAiBtn');
    if (aiBtn) aiBtn.addEventListener('click', function () {
      var data = aiCollect();
      var out = $('#bqAiOut');
      if (!out) return;
      if (data.q.length < 10) { out.innerHTML = notice('err', 'Type the question first, then ask AI to refine it.'); return; }
      if (data.options.some(function (o) { return !o; })) { out.innerHTML = notice('err', 'Fill in all four options first — AI needs every option to check for duplicates and giveaways.'); return; }
      var oldHtml = aiBtn.innerHTML;
      aiBtn.disabled = true;
      aiBtn.innerHTML = '<span class="spinner" aria-hidden="true"></span> Refining…';
      out.innerHTML = '<p class="small muted" role="status">AI is checking the wording, options and answer key…</p>';
      apiFetch('/api/admin/ai/refine', { method: 'POST', body: data })
        .then(function (r) { aiBtn.disabled = false; aiBtn.innerHTML = oldHtml; aiRender(r); })
        .catch(function (err) {
          aiBtn.disabled = false; aiBtn.innerHTML = oldHtml;
          out.innerHTML = notice('err', 'AI refine failed: ' + esc(err.message || 'error'));
        });
    });
    var flagTargetId = null;
    function patchQ(id, body) {
      return apiFetch('/api/admin/questions/' + encodeURIComponent(id), { method: 'PATCH', body: body });
    }
    function openBankDetail(q) {
      var body2 = $('#bqDetailBody'); if (!body2) return;
      var st = q.status || 'published';
      var optsHtml = (q.options || []).map(function (o, i) {
        return '<div class="opt-line" style="align-items:flex-start"><span class="tag ' + (i === q.answer ? 'ok' : '') + '">' + 'ABCD'[i] + '</span><span style="flex:1">' + esc(o) + (i === q.answer ? ' <strong>(keyed correct)</strong>' : '') + '</span></div>';
      }).join('');
      body2.innerHTML = '<p class="q-stem">' + esc(q.q) + '</p>' + optsHtml +
        '<p class="small muted"><strong>Explanation:</strong> ' + esc(q.explanation || '—') + '</p>' +
        '<p style="display:flex;gap:6px;flex-wrap:wrap">' + statusTag(st) + '<span class="chip">' + esc(subjectName(q.subjectId)) + '</span><span class="chip">' + esc(topicName(q.subjectId, q.topicId)) + '</span>' +
        (q.difficulty ? '<span class="tag alt">' + esc(q.difficulty) + '</span>' : '') + (q.yearTag ? '<span class="tag">' + esc(q.yearTag) + '</span>' : '') + (q.source ? '<span class="chip">' + esc(q.source) + '</span>' : '') + '</p>' +
        (q.flagReason ? '<div class="notice warn"><span><strong>Flag reason:</strong> ' + esc(q.flagReason) + '</span></div>' : '') +
        '<div class="field"><label class="flabel" for="bqFixAnswer">Set correct answer</label><select class="text-input" id="bqFixAnswer">' +
        (q.options || []).map(function (o, i) { return '<option value="' + i + '"' + (i === q.answer ? ' selected' : '') + '>' + 'ABCD'[i] + '. ' + esc(String(o).slice(0, 60)) + '</option>'; }).join('') + '</select></div>' +
        '<div class="actions" style="justify-content:flex-end;flex-wrap:wrap"><button type="button" class="btn btn-ghost btn-sm" data-bq-close>Close</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" id="bqDetailDraft">Back to draft</button>' +
        '<button type="button" class="btn btn-primary btn-sm" id="bqDetailSaveAnswer">Save correct answer</button>' +
        '<button type="button" class="btn btn-primary btn-sm" id="bqDetailPublish">Publish</button></div>';
      var dlg = $('#bqDetailDlg');
      if (dlg && !dlg.open && dlg.showModal) dlg.showModal();
      $all('[data-bq-close]', body2.parentNode).forEach(function (b) {
        b.onclick = function () { var d2 = b.closest('dialog'); if (d2) d2.close(); };
      });
      var saveBtn = $('#bqDetailSaveAnswer');
      if (saveBtn) saveBtn.addEventListener('click', function () {
        var v = parseInt($('#bqFixAnswer').value, 10);
        patchQ(q.id, { answer: v }).then(function () { q.answer = v; openBankDetail(q); applyFilters(); }).catch(function () {});
      });
      var pubBtn = $('#bqDetailPublish');
      if (pubBtn) pubBtn.addEventListener('click', function () {
        patchQ(q.id, { status: 'published' }).then(function () { q.status = 'published'; if (dlg) dlg.close(); applyFilters(); }).catch(function () {});
      });
      var drBtn = $('#bqDetailDraft');
      if (drBtn) drBtn.addEventListener('click', function () {
        patchQ(q.id, { status: 'draft' }).then(function () { q.status = 'draft'; if (dlg) dlg.close(); applyFilters(); }).catch(function () {});
      });
    }
    var flagSend = $('#bqFlagSend');
    if (flagSend) flagSend.addEventListener('click', function () {
      var item = BQ.all.filter(function (x) { return x.id === flagTargetId; })[0];
      if (!item) return;
      var reason = ($('#bqFlagReason').value || '').trim();
      patchQ(item.id, { status: 'flagged', flagReason: reason }).then(function () {
        item.status = 'flagged'; item.flagReason = reason;
        var fd = $('#bqFlagDlg'); if (fd) fd.close();
        applyFilters();
      }).catch(function () {});
    });
    $all('[data-bq-close]').forEach(function (b) {
      b.addEventListener('click', function () { var d2 = b.closest('dialog'); if (d2) d2.close(); });
    });
    loadBank();
  }
  function viewAdminUsers() {
    if (!guardStaff()) return;
    var head = adminHead('Users', 'Accounts, roles and student performance');
    if (user.role !== 'admin' && user.role !== 'superadmin') {
      render(adminShell('users', head + notice('warn', 'User accounts are managed by admins. Teachers can manage the question bank. Role changes and account upgrades are handled by the super admin.')), 'admin');
      return;
    }
    render(adminShell('users', head +
      '<div class="search-box">' + ICON.search.replace('<svg', '<svg width="19" height="19"') + '<input id="auSearch" class="text-input" type="search" placeholder="Search by name or email" aria-label="Search users"></div>' +
      '<div id="auMsg"></div>' +
      '<div id="auBody"><div class="load-note" role="status"><span><span class="spinner-note" aria-hidden="true"></span>Loading users…</span></div></div>' +
      (user.role === 'superadmin' ? '' : '<p class="small muted" style="margin-top:12px">Role changes and account upgrades are handled by the super admin.</p>')), 'admin');
    function fmtDate(x) {
      if (!x) return '—';
      var d = new Date(x);
      return isNaN(d) ? '—' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    }
    function renderRows(filter) {
      var q = (filter || '').trim().toLowerCase();
      var rows = AU.all.filter(function (u) { return !q || (u.name + ' ' + u.email).toLowerCase().indexOf(q) !== -1; });
      var body = $('#auBody'); if (!body) return;
      if (!rows.length) { body.innerHTML = '<div class="empty-state"><h3>No users match</h3><p>Try a different search.</p></div>'; return; }
      body.innerHTML = '<table class="subject-table"><thead><tr><th scope="col">User</th><th scope="col">Role</th><th scope="col">Course</th><th scope="col">Joined</th><th scope="col">Answered</th><th scope="col">Accuracy</th></tr></thead><tbody>' +
        rows.map(function (u) {
          var found = u.courseId ? findCourse(u.courseId) : null;
          var opts = [['student', 'Student'], ['teacher', 'Teacher'], ['admin', 'Admin'], ['superadmin', 'Super admin']].map(function (r) {
            return '<option value="' + r[0] + '"' + (u.role === r[0] ? ' selected' : '') + '>' + r[1] + '</option>';
          }).join('');
          var self = u.id === user.id;
          var roleDisabled = (user.role !== 'superadmin' || self) ? ' disabled title="' + (user.role !== 'superadmin' ? 'Only the super admin can change roles' : 'You cannot change your own role') + '"' : '';
          return '<tr><td><strong>' + esc(u.name) + '</strong><br><span class="small muted">' + esc(u.email) + (self ? ' (you)' : '') + '</span></td>' +
            '<td><select class="text-input role-select" data-user-id="' + esc(u.id) + '" style="min-height:40px;padding:6px 10px;width:auto;font-size:.9rem"' + roleDisabled + ' aria-label="Role for ' + esc(u.name) + '">' + opts + '</select></td>' +
            '<td>' + (found ? esc(found.course.name) : '—') + '</td><td>' + fmtDate(u.createdAt) + '</td>' +
            '<td class="mono small">' + (u.answered || 0) + '</td><td>' + (u.accuracy == null ? '—' : u.accuracy + '%') + '</td></tr>';
        }).join('') + '</tbody></table>';
      $all('.role-select', body).forEach(function (sel) {
        sel.addEventListener('change', function () {
          var id = sel.getAttribute('data-user-id');
          var role = sel.value;
          sel.disabled = true;
          apiFetch('/api/admin/users/' + encodeURIComponent(id), { method: 'PATCH', body: { role: role } })
            .then(function () {
              var it = AU.all.filter(function (x) { return x.id === id; })[0];
              if (it) it.role = role;
              $('#auMsg').innerHTML = notice('ok', 'Role updated.');
              sel.disabled = user.role !== 'superadmin';
            })
            .catch(function (err) {
              $('#auMsg').innerHTML = notice('err', 'Could not update role: ' + esc(err.message || 'error'));
              sel.disabled = user.role !== 'superadmin';
              sel.value = (AU.all.filter(function (x) { return x.id === id; })[0] || {}).role || 'student';
            });
        });
      });
    }
    $('#auSearch').addEventListener('input', function () { renderRows(this.value); });
    apiFetch('/api/admin/users').then(function (r) {
      AU.all = r.users || [];
      renderRows('');
    }).catch(function (err) {
      var b = $('#auBody');
      if (b) b.innerHTML = notice('err', 'Could not load users: ' + esc(err.message || 'error'));
    });
  }

  /* ---------- Welcome advert (first-visit gate for signed-out visitors) ---------- */
  function goWelcome() {
    document.body.classList.add('on-welcome');
    try { window.history.replaceState(null, '', '#/welcome'); } catch (e) { location.hash = '#/welcome'; }
    viewWelcome();
  }
  function featRow(img, title, text, bullets, rev) {
    return '<section class="welcome-feat' + (rev ? ' rev' : '') + '">' +
      '<img src="' + img + '" alt="SciencePrep: ' + esc(title) + '" loading="lazy">' +
      '<div><h2>' + esc(title) + '</h2><p class="muted">' + esc(text) + '</p>' +
      '<ul class="feat-list">' + bullets.map(function (b) { return '<li>' + ICON.check + '<span>' + esc(b) + '</span></li>'; }).join('') + '</ul></div></section>';
  }
  function viewWelcome() {
    var html =
      '<div class="welcome-top">' +
        '<a class="brand" href="#/welcome" aria-label="SciencePrep welcome"><img class="brand-logo" src="assets/scienceprep-logo.svg" alt=""><span class="brand-word">Science<span class="brand-accent">Prep</span><small>O-Level entrance prep</small></span></a>' +
        '<span class="welcome-top-ctas"><a class="btn btn-ghost btn-sm" href="#/login" data-cta="login">Log in</a><a class="btn btn-primary btn-sm" href="#/signup" data-cta="signup">Sign up free</a></span>' +
      '</div>' +
      '<section class="hero welcome-hero"><h1>Your entrance exam, made simple.</h1>' +
        '<p class="lede" style="margin-inline:auto">Pick your course, learn topic by topic with lesson films, and practise with explained answers until you walk in ready.</p>' +
        '<p class="actions" style="justify-content:center"><a class="btn btn-primary" href="#/signup" data-cta="signup">Sign up free</a><button type="button" class="btn btn-ghost" id="watchFilmBtn">Watch the 30-second film</button></p>' +
        '<p class="small muted" style="margin-top:14px">For WAEC, NECO and JAMB-pattern entrance exams · Free to start</p>' +
      '</section>' +
      '<section id="promoFilm" class="welcome-film"><h2 style="text-align:center">See SciencePrep in action</h2>' +
        '<p class="muted" style="text-align:center;max-width:62ch;margin:0 auto 16px">A quick tour with commentary: choosing a course, watching a lesson, answering questions and tracking your progress.</p>' +
        '<div class="promo-frame"><video id="promoVideo" controls playsinline preload="none" poster="assets/promo/poster.jpg" src="assets/promo/promo.mp4" aria-label="SciencePrep promo film with commentary and music"></video></div>' +
        '<p class="small muted" style="text-align:center;margin-top:10px">Press play — sound on for the commentary and music.</p>' +
      '</section>' +
      featRow('assets/promo/shot-home.jpg', 'Pick your course once',
        'Choose Software Engineering, Medicine, or Pure & Applied Sciences and SciencePrep loads your exact subject combination. No more guessing which subjects you need.',
        ['Exact subject combinations per course', 'English and Mathematics always included', 'Change your course anytime in setup'], false) +
      featRow('assets/promo/shot-video.jpg', 'Learn with lesson films',
        'Every topic opens with a lesson film you can control: jump between chapters, read the synced transcript, and pick up right where you left off next visit.',
        ['Chapter markers and seek bar', 'Captions and a synced transcript', 'Continue watching saved per topic'], true) +
      featRow('assets/promo/shot-practice.jpg', 'Practise with instant explanations',
        'Answer a question and immediately see why the correct answer is correct, with the working shown step by step. Newest exam years come first.',
        ['Instant feedback with working', 'WAEC past-paper questions included', 'Answers saved to your account'], false) +
      featRow('assets/promo/shot-progress.jpg', 'See yourself improve',
        'Your dashboard tracks questions answered, accuracy and daily activity, then points you at the weakest topic to practise next.',
        ['Accuracy by subject', 'Weak-topic recommendations', 'Day-by-day activity chart'], true) +
      '<div class="section-head"><h2>How it works</h2></div>' +
      '<div class="welcome-steps">' +
        '<div class="card step-card"><span class="step-node">1</span><h3>Create your free account</h3><p class="muted">Sign up in under a minute. Your progress is saved, so you can stop and continue on any device.</p></div>' +
        '<div class="card step-card"><span class="step-node">2</span><h3>Choose your course</h3><p class="muted">A short 3-step setup loads your exact subjects, exam year and daily study target.</p></div>' +
        '<div class="card step-card"><span class="step-node">3</span><h3>Learn, practise, track</h3><p class="muted">Work through topics with films and exercises, answer practice questions, and watch your dashboard grow.</p></div>' +
      '</div>' +
      '<section class="welcome-cta"><h2>Ready to walk in ready?</h2>' +
        '<p class="muted" style="max-width:56ch;margin:0 auto 18px">Join free today and start with your first topic in the next two minutes.</p>' +
        '<p class="actions" style="justify-content:center"><a class="btn btn-amber" href="#/signup" data-cta="signup">Sign up free</a><a class="btn btn-ghost" href="#/login" data-cta="login" style="background:transparent;color:var(--on-stage);border-color:var(--on-stage-muted)">Log in</a></p>' +
        '<p style="margin-top:14px"><a href="#/" data-cta="explore" style="color:var(--on-stage-muted)">Explore the app without signing up</a></p>' +
      '</section>' +
      '<p class="small muted" style="text-align:center;margin:18px 0 4px">Questions include original SciencePrep items and WAEC past-paper questions, each labelled with its source.<br>Promo film music: an original phonk-style loop made for SciencePrep.</p>';
    render(html, 'welcome');
    $all('[data-cta]', app).forEach(function (el) {
      el.addEventListener('click', function () { markSeenAdvert(); });
    });
    var watch = $('#watchFilmBtn'), video = $('#promoVideo');
    if (watch && video) watch.addEventListener('click', function () {
      video.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
      var pr = video.play();
      if (pr && pr.catch) pr.catch(function () {});
    });
  }

  /* ---------- Settings ---------- */
  var THEMES = [
    { id: 'paper-lab', name: 'Paper Lab', sw: ['#F7F3EC', '#147A4A', '#F59E0B'] },
    { id: 'midnight-phonk', name: 'Midnight Phonk', sw: ['#101014', '#A3E635', '#FACC15'] },
    { id: 'ocean-depth', name: 'Ocean Depth', sw: ['#EDF4F7', '#0E7490', '#F59E0B'] },
    { id: 'sunset-ember', name: 'Sunset Ember', sw: ['#FBF1E8', '#C2410C', '#FB923C'] },
    { id: 'cream-scholar', name: 'Cream Scholar', sw: ['#FAF6EE', '#B45309', '#EAB308'] },
    { id: 'forest-mono', name: 'Forest Mono', sw: ['#FFFFFF', '#111111', '#16A34A'] },
    { id: 'royal-gold', name: 'Royal Gold', sw: ['#12141B', '#C9A227', '#E7C98B'] },
    { id: 'rose-studio', name: 'Rose Studio', sw: ['#FBF3F3', '#B02A4A', '#FB7185'] },
    { id: 'arctic-ice', name: 'Arctic Ice', sw: ['#F2F6FA', '#1D4ED8', '#38BDF8'] },
    { id: 'neon-circuit', name: 'Neon Circuit', sw: ['#0A0F0D', '#00E676', '#FFEA00'] }
  ];
  function applyTheme(id, persist) {
    var t = id || '';
    if (t) document.documentElement.setAttribute('data-theme', t);
    else document.documentElement.removeAttribute('data-theme');
    try { if (t) localStorage.setItem('scienceprep_theme_v1', t); else localStorage.removeItem('scienceprep_theme_v1'); } catch (e) {}
    try { var lf = document.querySelector('iframe.lab-frame'); if (lf && lf.contentWindow) lf.contentWindow.postMessage({ type: 'sp-theme', theme: t || 'paper-lab' }, '*'); } catch (e) {}
    if (persist && user && apiMode && t) profileSync({ theme: t });
  }
  var UNI_DATA = null, UNI_LOADED = false;
  function loadUniversities(cb) {
    if (UNI_LOADED) { cb(UNI_DATA); return; }
    fetch('assets/data/universities.json').then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      UNI_DATA = Array.isArray(d) ? d : null; UNI_LOADED = true; cb(UNI_DATA);
    }).catch(function () { UNI_DATA = null; UNI_LOADED = true; cb(null); });
  }
  var confirmAction = null;
  function viewSettings() {
    var logged = !!user;
    var initials = ((user && user.name) || 'S').split(/\s+/).map(function (w) { return w[0] || ''; }).slice(0, 2).join('').toUpperCase();
    var avatarHtml = (user && user.avatar)
      ? '<img class="avatar-lg" src="' + esc(user.avatar) + '" alt="Your profile photo">'
      : '<span class="avatar-fallback" aria-hidden="true">' + esc(initials) + '</span>';
    function fmtDate(x) {
      if (!x) return '';
      var d = new Date(x);
      return isNaN(d) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    }
    var curTheme = document.documentElement.getAttribute('data-theme') || 'paper-lab';
    var themeCards = THEMES.map(function (t) {
      return '<button type="button" class="theme-card' + (curTheme === t.id ? ' sel' : '') + '" data-theme-set="' + t.id + '" aria-pressed="' + (curTheme === t.id) + '">' +
        '<span class="theme-swatches">' + t.sw.map(function (c) { return '<i style="background:' + c + '"></i>'; }).join('') + '</span><strong>' + esc(t.name) + '</strong></button>';
    }).join('');
    var courseOpts = DATA.faculties.map(function (f) {
      return '<optgroup label="' + esc(f.name) + '">' + f.courses.map(function (c) {
        return '<option value="' + c.id + '"' + (user && user.courseId === c.id ? ' selected' : '') + '>' + esc(c.name) + '</option>';
      }).join('') + '</optgroup>';
    }).join('');
    var goalRadios = [['admission', 'Get admission this year'], ['foundation', 'Build a strong foundation'], ['catchup', 'Catch up before mock exams']].map(function (g) {
      return '<label class="radio-card"><input type="radio" name="setGoal" value="' + g[0] + '"' + (user && user.goal === g[0] ? ' checked' : '') + '><span><strong>' + g[1] + '</strong></span></label>';
    }).join('');
    var dailyRadios = [['15', '15 minutes a day'], ['30', '30 minutes a day'], ['60', '60 minutes a day']].map(function (g) {
      return '<label class="radio-card"><input type="radio" name="setDaily" value="' + g[0] + '"' + (user && String(user.dailyTarget) === g[0] ? ' checked' : '') + '><span><strong>' + g[1] + '</strong></span></label>';
    }).join('');
    var dis = logged ? '' : ' disabled';
    var html = '<h1>Settings</h1><p class="muted" style="max-width:64ch">Your profile, course and university, appearance, study preferences and account security. Changes save to your SciencePrep account.</p>';
    if (!logged) html += notice('warn', 'You are browsing without an account. <a href="#/login"><strong>Log in</strong></a> or <a href="#/signup"><strong>sign up</strong></a> to save your photo, course and preferences on the server. Theme and motion preferences still work on this device.');
    html += '<div class="settings-grid">';
    html += '<section class="set-card"><h2>Profile</h2><fieldset' + dis + ' style="border:0;padding:0;margin:0">' +
      '<div class="profile-row">' + avatarHtml +
      '<div style="flex:1;min-width:220px"><div class="field" style="margin-bottom:6px"><label class="flabel" for="setName">Display name</label><input class="text-input" id="setName" value="' + esc(user ? user.name || '' : '') + '"></div>' +
      '<p class="small muted" style="margin:0">' + esc(user ? user.email || '' : '') + (user && user.role ? ' · ' + esc(user.role) : '') + (user && user.createdAt ? ' · Member since ' + fmtDate(user.createdAt) : '') + '</p></div></div>' +
      '<p class="actions"><button type="button" class="btn btn-ghost btn-sm" id="setAvatarBtn">Change photo</button>' +
      (user && user.avatar ? '<button type="button" class="btn btn-quiet btn-sm" id="setAvatarRemove">Remove photo</button>' : '') +
      '<input type="file" id="setAvatarInput" accept="image/png,image/jpeg,image/webp" class="sr-only" aria-label="Upload profile photo">' +
      '<button type="button" class="btn btn-primary btn-sm" id="setSaveName">Save name</button></p>' +
      '<div id="setProfileMsg"></div></fieldset></section>';
    html += '<section class="set-card"><h2>Course and university</h2><fieldset' + dis + ' style="border:0;padding:0;margin:0">' +
      '<div class="field"><label class="flabel" for="setUni">My university</label><div id="setUniWrap"><p class="muted small">Loading university list…</p></div></div>' +
      '<div class="field"><label class="flabel" for="setCourse">My course</label><select class="text-input" id="setCourse">' + courseOpts + '</select></div>' +
      '<div id="setUniMatch" class="uni-match"></div>' +
      '<p class="actions"><button type="button" class="btn btn-primary btn-sm" id="setSaveCourse">Save course and university</button></p><div id="setCourseMsg"></div>' +
      '<p class="small muted">Your home page subjects follow your course. When your university is listed, its exact UTME combination and cut-off or JUPEB points target appear here.</p></fieldset></section>';
    html += '<section class="set-card"><h2>Appearance</h2><p class="muted">Pick a theme for the whole page. It applies instantly and is remembered on this device (and synced to your account when signed in).</p>' +
      '<div class="theme-grid" id="themeGrid">' + themeCards + '</div>' +
      '<div class="qform-grid" style="margin-top:16px">' +
      '<div class="field"><label class="flabel" for="setMotion">Motion</label><select class="text-input" id="setMotion"><option value="auto">Auto (follow system)</option><option value="reduce">Reduce motion</option></select></div>' +
      '<div class="field"><label class="flabel" for="setSound">Player sound effects</label><select class="text-input" id="setSound"><option value="on">On</option><option value="off">Off</option></select></div>' +
      '</div></section>';
    html += '<section class="set-card"><h2>Study preferences</h2><fieldset' + dis + ' style="border:0;padding:0;margin:0">' +
      '<div class="field"><label class="flabel" for="setYear">Exam year</label><select class="text-input" id="setYear"><option value="">Not sure yet</option>' +
      [2027, 2028, 2029, 2030].map(function (y) { return '<option value="' + y + '"' + (user && String(user.examYear) === String(y) ? ' selected' : '') + '>' + y + ' intake</option>'; }).join('') + '</select></div>' +
      '<fieldset style="border:0;padding:0;margin:0 0 16px"><legend class="flabel">Your goal this season</legend><div class="pick-list">' + goalRadios + '</div></fieldset>' +
      '<fieldset style="border:0;padding:0;margin:0"><legend class="flabel">Daily target</legend><div class="pick-list">' + dailyRadios + '</div></fieldset>' +
      '<p class="actions"><button type="button" class="btn btn-primary btn-sm" id="setSaveStudy">Save study preferences</button></p><div id="setStudyMsg"></div></fieldset></section>';
    if (isStaffUser()) {
      var stuOnNow = studentModeOn();
      html += '<section class="set-card"><h2>Student mode (for admins &amp; teachers)</h2>' +
        '<p class="muted">Preview SciencePrep exactly as a student sees it. While student mode is on, admin pages send you back home; turn it off here to return to your staff tools.</p>' +
        '<p class="actions"><button type="button" class="btn btn-ghost btn-sm" id="stuModeToggle" aria-pressed="' + stuOnNow + '">' + (stuOnNow ? 'Student mode: On — you are viewing as a student' : 'Student mode: Off') + '</button></p></section>';
    }
    if (logged) {
      html += '<section class="set-card"><h2>Suggestion box</h2>' +
        '<p class="muted">Found a bug or have an idea to improve SciencePrep? Send it to the team.</p>' +
        '<div class="field"><label class="flabel" for="setSugKind">Type</label><select class="text-input" id="setSugKind"><option value="bug">Bug report</option><option value="feature">Feature suggestion</option><option value="other">Other</option></select></div>' +
        '<div class="field"><label class="flabel" for="setSugMsg">Your message</label><textarea class="text-input" id="setSugMsg" rows="4" placeholder="Tell us what happened, or what you would like to see…"></textarea></div>' +
        '<p class="actions"><button type="button" class="btn btn-primary btn-sm" id="setSugSend">Send suggestion</button></p><div id="setSugNotice"></div></section>';
    }
    if (logged && user && user.role === 'student') {
      html += '<section class="set-card" id="upgradeCard"><h2>Request teacher upgrade</h2>' +
        '<p class="muted">Teacher accounts can set questions and run classes. For safety, upgrade requests open once your account is at least 3 months old. Tell us why you would like a teacher account and the super admin will review it.</p>' +
        '<div id="upgradeBox"><p class="muted small">Checking your account age…</p></div><div id="upgradeMsg"></div></section>';
    }
    if (logged) {
      html += '<section class="set-card"><h2>Account and security</h2>' +
        '<form id="setPwForm" novalidate><div id="setPwMsg"></div>' +
        '<div class="field"><label class="flabel" for="setCur">Current password</label><input class="text-input" id="setCur" type="password" autocomplete="current-password" required></div>' +
        '<div class="field"><label class="flabel" for="setNew">New password</label><input class="text-input" id="setNew" type="password" autocomplete="new-password" aria-describedby="setNewHelp"><p class="small muted" id="setNewHelp" style="margin-top:6px">At least 8 characters, with a letter and a number.</p></div>' +
        '<div class="field"><label class="flabel" for="setNew2">Repeat new password</label><input class="text-input" id="setNew2" type="password" autocomplete="new-password" required></div>' +
        '<button type="submit" class="btn btn-primary btn-sm" id="setPwBtn">Change password</button></form></section>' +
        '<section class="set-card danger-zone"><h2 style="color:var(--danger)">Danger zone</h2><div id="setSecMsg"></div>' +
        '<p class="actions"><button type="button" class="btn btn-ghost btn-sm" id="setResetBtn">Reset my progress</button>' +
        '<button type="button" class="btn btn-danger-ghost btn-sm" id="setDeleteBtn">Delete my account</button></p>' +
        '<p class="small muted">Resetting progress clears answered questions, topics and video positions on your account. Deleting your account removes it permanently.</p></section>' +
        '<dialog class="confirm" id="setConfirm" aria-labelledby="setConfirmTitle"><h2 id="setConfirmTitle"></h2><p id="setConfirmMsg" class="muted"></p>' +
        '<div id="setDelPassWrap" hidden><div class="field"><label class="flabel" for="setDelPass">Enter your password to confirm</label><input class="text-input" id="setDelPass" type="password" autocomplete="current-password"></div></div>' +
        '<div class="actions" style="justify-content:flex-end"><button type="button" class="btn btn-ghost btn-sm" data-close>Cancel</button><button type="button" class="btn btn-primary btn-sm" id="setConfirmYes">Confirm</button></div></dialog>';
    }
    html += '</div>';
    render(html, 'settings');

    $all('[data-theme-set]').forEach(function (b) {
      b.addEventListener('click', function () {
        applyTheme(b.getAttribute('data-theme-set'), true);
        $all('[data-theme-set]').forEach(function (x) {
          var on = x === b;
          x.classList.toggle('sel', on);
          x.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
      });
    });
    var motionSel = $('#setMotion'), soundSel = $('#setSound');
    try {
      if (motionSel) motionSel.value = localStorage.getItem('scienceprep_motion_v1') === 'reduce' ? 'reduce' : 'auto';
      if (soundSel) soundSel.value = localStorage.getItem('scienceprep_sound_v1') === 'off' ? 'off' : 'on';
    } catch (e) {}
    if (motionSel) motionSel.addEventListener('change', function () {
      try { localStorage.setItem('scienceprep_motion_v1', motionSel.value); } catch (e) {}
    });
    if (soundSel) soundSel.addEventListener('change', function () {
      try { localStorage.setItem('scienceprep_sound_v1', soundSel.value); } catch (e) {}
    });

    function getUniValue() { var el = $('#setUni'); return el ? String(el.value || '').trim() : ''; }
    function renderUniMatch() {
      var box = $('#setUniMatch'); if (!box) return;
      var courseId = ($('#setCourse') || {}).value || '';
      var uniKey = getUniValue();
      if (!UNI_DATA || !uniKey) {
        box.innerHTML = '<p class="small muted">University listings are being compiled. Your standard course subjects apply meanwhile.</p>';
        return;
      }
      var uni = UNI_DATA.filter(function (u) { return (u.shortName || u.name) === uniKey; })[0];
      if (!uni) { box.innerHTML = '<p class="small muted">No listing yet for this university.</p>'; return; }
      var entry = (uni.courses || []).filter(function (c) { return c.courseId === courseId; })[0];
      if (!entry) {
        box.innerHTML = notice('warn', '<strong>' + esc(uni.name) + '</strong> has no listed entry for your selected course yet. Your standard course subjects still apply.');
        return;
      }
      var chips = '';
      if (entry.jambCutoff) chips += '<span class="tag alt">JAMB target: ' + esc(entry.jambCutoff.score) + ' (' + esc(entry.jambCutoff.year || '') + ')</span>';
      if (entry.jupeb) chips += '<span class="tag">' + (entry.jupeb.minPoints ? 'JUPEB: at least ' + esc(entry.jupeb.minPoints) + ' points' : 'JUPEB accepted — see university notes') + '</span>';
      box.innerHTML = '<div class="notice ok" style="display:block"><strong>' + esc(uni.name) + ' — ' + esc(entry.universityCourseName || courseId) + '</strong>' +
        '<p class="small" style="margin:8px 0 4px">UTME subjects: ' + (entry.utmeSubjects || []).map(function (s2) { return '<span class="chip">' + esc(s2) + '</span>'; }).join(' ') + '</p>' +
        (entry.olevelCredits ? '<p class="small" style="margin:0">' + esc(entry.olevelCredits) + '</p>' : '') +
        (chips ? '<p style="display:flex;gap:6px;flex-wrap:wrap;margin:10px 0 0">' + chips + '</p>' : '') + '</div>';
    }
    loadUniversities(function (data) {
      var wrap = $('#setUniWrap'); if (!wrap) return;
      if (data && data.length) {
        wrap.innerHTML = '<select class="text-input" id="setUni"><option value="">Select your university (optional)</option>' +
          data.map(function (u) {
            var v = u.shortName || u.name;
            return '<option value="' + esc(v) + '"' + (user && user.university === v ? ' selected' : '') + '>' + esc(u.name) + (u.state ? ' · ' + esc(u.state) : '') + '</option>';
          }).join('') + '</select>';
        $('#setUni').addEventListener('change', renderUniMatch);
      } else {
        wrap.innerHTML = '<input class="text-input" id="setUni" placeholder="Type your university name" value="' + esc((user && user.university) || '') + '">';
      }
      renderUniMatch();
    });
    var courseSel = $('#setCourse');
    if (courseSel) courseSel.addEventListener('change', renderUniMatch);

    function saveProfile(partial, msgEl, okText) {
      if (apiMode && apiToken()) {
        return apiFetch('/api/me/profile', { method: 'PUT', body: partial }).then(function (r) {
          if (r && r.user) { user = r.user; saveJSON(LS_USER, user); }
          renderAuthArea();
          if (msgEl) msgEl.innerHTML = notice('ok', okText);
        }).catch(function (err) {
          if (msgEl) msgEl.innerHTML = notice('err', 'Could not save: ' + esc(err.message || 'error'));
        });
      }
      Object.keys(partial).forEach(function (k) { user[k] = partial[k]; });
      saveJSON(LS_USER, user);
      renderAuthArea();
      if (msgEl) msgEl.innerHTML = notice('ok', okText + ' (saved on this device)');
      return Promise.resolve();
    }
    var saveNameBtn = $('#setSaveName');
    if (saveNameBtn) saveNameBtn.addEventListener('click', function () {
      var nm = $('#setName').value.trim();
      if (nm.length < 2) { $('#setProfileMsg').innerHTML = notice('err', 'Please enter your name (at least 2 characters).'); return; }
      saveProfile({ name: nm }, $('#setProfileMsg'), 'Name saved.');
    });
    var avatarBtn = $('#setAvatarBtn'), avatarInput = $('#setAvatarInput');
    if (avatarBtn && avatarInput) avatarBtn.addEventListener('click', function () { avatarInput.click(); });
    if (avatarInput) avatarInput.addEventListener('change', function () {
      var file = avatarInput.files && avatarInput.files[0];
      if (!file) return;
      var msg = $('#setProfileMsg');
      var img = new Image();
      img.onload = function () {
        var scale = Math.min(1, 256 / Math.max(img.width, img.height));
        var cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(img.width * scale));
        cv.height = Math.max(1, Math.round(img.height * scale));
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        var url = cv.toDataURL('image/jpeg', 0.85);
        URL.revokeObjectURL(img.src);
        if (apiMode && apiToken()) {
          apiFetch('/api/me/avatar', { method: 'POST', body: { image: url } }).then(function (r) {
            user = r.user; saveJSON(LS_USER, user); viewSettings();
          }).catch(function (e) { if (msg) msg.innerHTML = notice('err', 'Could not save photo: ' + esc(e.message || 'error')); });
        } else {
          user.avatar = url; saveJSON(LS_USER, user); viewSettings();
        }
      };
      img.onerror = function () { if (msg) msg.innerHTML = notice('err', 'That image could not be read. Try a PNG or JPEG.'); };
      img.src = URL.createObjectURL(file);
    });
    var avatarRemove = $('#setAvatarRemove');
    if (avatarRemove) avatarRemove.addEventListener('click', function () {
      var msg = $('#setProfileMsg');
      if (apiMode && apiToken()) {
        apiFetch('/api/me/avatar', { method: 'DELETE' }).then(function (r) {
          user = r.user; saveJSON(LS_USER, user); viewSettings();
        }).catch(function (e) { if (msg) msg.innerHTML = notice('err', 'Could not remove photo: ' + esc(e.message || 'error')); });
      } else {
        user.avatar = null; saveJSON(LS_USER, user); viewSettings();
      }
    });
    var saveCourseBtn = $('#setSaveCourse');
    if (saveCourseBtn) saveCourseBtn.addEventListener('click', function () {
      var courseId = $('#setCourse').value;
      var university = getUniValue() || null;
      saveProfile({ courseId: courseId, university: university }, $('#setCourseMsg'), 'Course and university saved. Your home page subjects now follow this course.');
    });
    var saveStudyBtn = $('#setSaveStudy');
    if (saveStudyBtn) saveStudyBtn.addEventListener('click', function () {
      var yv = $('#setYear').value;
      var gEl = document.querySelector('input[name="setGoal"]:checked');
      var dEl = document.querySelector('input[name="setDaily"]:checked');
      saveProfile({
        examYear: yv ? parseInt(yv, 10) : null,
        goal: gEl ? gEl.value : null,
        dailyTarget: dEl ? dEl.value : null
      }, $('#setStudyMsg'), 'Study preferences saved.');
    });
    var stuToggle = $('#stuModeToggle');
    if (stuToggle) stuToggle.addEventListener('click', function () {
      setStudentMode(!studentModeOn());
      location.reload();
    });
    var sugSendBtn = $('#setSugSend');
    if (sugSendBtn) sugSendBtn.addEventListener('click', function () {
      var out = $('#setSugNotice');
      var kindEl = $('#setSugKind'), msgEl = $('#setSugMsg');
      var kind = kindEl ? kindEl.value : 'other';
      var message = msgEl ? msgEl.value.trim() : '';
      if (message.length < 3) { if (out) out.innerHTML = notice('err', 'Please write a little more so we can help.'); return; }
      sugSendBtn.disabled = true;
      apiFetch('/api/me/suggestions', { method: 'POST', body: { kind: kind, message: message } })
        .then(function () {
          sugSendBtn.disabled = false;
          if (out) out.innerHTML = notice('ok', 'Thanks — your suggestion was sent.');
          if (msgEl) msgEl.value = '';
        })
        .catch(function (err) {
          sugSendBtn.disabled = false;
          if (out) out.innerHTML = notice('err', 'Could not send suggestion: ' + esc(err.message || 'error'));
        });
    });
    var upgradeBox = $('#upgradeBox');
    if (upgradeBox) {
      var renderUpgrade = function (createdAtStr) {
        var created = createdAtStr ? new Date(createdAtStr) : null;
        if (!created || isNaN(created)) {
          upgradeBox.innerHTML = '<p class="muted small">We could not check your account age. Please reload Settings and try again.</p>';
          return;
        }
        var eligibleAt = new Date(created.getTime() + 90 * 24 * 60 * 60 * 1000);
        if (new Date() < eligibleAt) {
          upgradeBox.innerHTML = '<p class="muted">You can request from <strong>' + esc(fmtDate(eligibleAt)) + '</strong>. Your account needs to be at least 3 months old before a teacher upgrade can be requested.</p>' +
            '<p class="actions"><button type="button" class="btn btn-primary btn-sm" disabled>Request teacher upgrade</button></p>';
          return;
        }
        upgradeBox.innerHTML = '<div class="field"><label class="flabel" for="upgradeReason">Why do you want a teacher account?</label><input class="text-input" id="upgradeReason" type="text" placeholder="e.g. I help classmates practise and set questions for my class"></div>' +
          '<p class="actions"><button type="button" class="btn btn-primary btn-sm" id="upgradeSendBtn">Request teacher upgrade</button></p>';
        var upBtn = $('#upgradeSendBtn');
        if (upBtn) upBtn.addEventListener('click', function () {
          var msgOut = $('#upgradeMsg');
          var reasonEl = $('#upgradeReason');
          var reason = reasonEl ? reasonEl.value.trim() : '';
          if (reason.length < 3) { if (msgOut) msgOut.innerHTML = notice('err', 'Please add a short reason so the super admin can review your request.'); return; }
          upBtn.disabled = true;
          apiFetch('/api/me/upgrade-request', { method: 'POST', body: { reason: reason } })
            .then(function () {
              if (msgOut) msgOut.innerHTML = notice('ok', 'Request sent — the super admin will review it. We will notify you here in the app.');
              if (reasonEl) reasonEl.disabled = true;
            })
            .catch(function (err) {
              upBtn.disabled = false;
              if (err.status === 409) {
                if (msgOut) msgOut.innerHTML = notice('warn', 'You already have a pending teacher upgrade request — please wait for the super admin to review it.');
              } else if (err.status === 403 && err.eligibleAt) {
                if (msgOut) msgOut.innerHTML = notice('err', 'You can request from <strong>' + esc(fmtDate(err.eligibleAt)) + '</strong>. Accounts need to be at least 3 months old.');
              } else if (msgOut) {
                msgOut.innerHTML = notice('err', 'Could not send request: ' + esc(err.message || 'error'));
              }
            });
        });
      };
      if (apiMode && apiToken()) {
        apiFetch('/api/me').then(function (r) {
          if (r && r.user) { user = r.user; saveJSON(LS_USER, user); renderUpgrade(r.user.createdAt || (user && user.createdAt)); }
          else renderUpgrade(user && user.createdAt);
        }).catch(function () { renderUpgrade(user && user.createdAt); });
      } else {
        renderUpgrade(user && user.createdAt);
      }
    }
    var pwForm = $('#setPwForm');
    if (pwForm) pwForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var msg = $('#setPwMsg');
      var cur = $('#setCur').value, nw = $('#setNew').value, nw2 = $('#setNew2').value;
      if (nw.length < 8 || !/[A-Za-z]/.test(nw) || !/\d/.test(nw)) { msg.innerHTML = notice('err', 'New password must be at least 8 characters, with a letter and a number.'); return; }
      if (nw !== nw2) { msg.innerHTML = notice('err', 'New passwords do not match.'); return; }
      var btn = $('#setPwBtn');
      btn.disabled = true;
      apiFetch('/api/me/password', { method: 'POST', body: { currentPassword: cur, newPassword: nw } })
        .then(function () {
          btn.disabled = false;
          msg.innerHTML = notice('ok', 'Password changed.');
          $('#setCur').value = ''; $('#setNew').value = ''; $('#setNew2').value = '';
        })
        .catch(function (err) {
          btn.disabled = false;
          msg.innerHTML = notice('err', esc(err.message || 'Could not change password.'));
        });
    });
    function askConfirm(title, text, cta, withPass, fn) {
      $('#setConfirmTitle').textContent = title;
      $('#setConfirmMsg').textContent = text;
      $('#setDelPassWrap').hidden = !withPass;
      var p = $('#setDelPass'); if (p) p.value = '';
      $('#setConfirmYes').textContent = cta;
      confirmAction = fn;
      var d = $('#setConfirm');
      if (d && d.showModal) d.showModal();
    }
    var resetBtn = $('#setResetBtn'), deleteBtn = $('#setDeleteBtn');
    if (resetBtn) resetBtn.addEventListener('click', function () {
      askConfirm('Reset my progress?', 'This clears your answered questions, topic completions, video positions and study working on your account. This cannot be undone.', 'Reset progress', false, function () {
        progress = { answered: {}, attempts: 0, correct: 0, completedTopics: {}, video: {}, activity: {}, work: {} };
        saveJSON(LS_PROG, progress);
        scheduleSync();
        var d = $('#setConfirm'); if (d) d.close();
        var m = $('#setSecMsg'); if (m) m.innerHTML = notice('ok', 'Progress reset. Fresh start — good luck!');
      });
    });
    if (deleteBtn) deleteBtn.addEventListener('click', function () {
      askConfirm('Delete my account?', 'Your account, profile photo and saved progress will be permanently removed. Enter your password to confirm.', 'Delete account', true, function () {
        var pass = $('#setDelPass').value;
        if (!pass) { $('#setConfirmMsg').textContent = 'Please enter your password to continue.'; return; }
        apiFetch('/api/me', { method: 'DELETE', body: { password: pass } })
          .then(function () {
            setApiToken(null); user = null;
            try { localStorage.removeItem(LS_USER); } catch (e) {}
            progress = { answered: {}, attempts: 0, correct: 0, completedTopics: {}, video: {}, activity: {}, work: {} };
            saveJSON(LS_PROG, progress);
            location.hash = '#/';
          })
          .catch(function (err) {
            $('#setConfirmMsg').textContent = 'Could not delete account: ' + (err.message || 'error');
          });
      });
    });
    var cYes = $('#setConfirmYes');
    if (cYes) cYes.addEventListener('click', function () { if (confirmAction) confirmAction(); });
    var cClose = $('[data-close]');
    if (cClose) cClose.addEventListener('click', function () { var d = $('#setConfirm'); if (d) d.close(); });
  }

  /* ---------- Study sessions + spaced repetition ---------- */
  var REVIEW_INTERVALS = [1, 3, 7, 14, 30];
  function addDaysISO(days) { var d = new Date(); d.setDate(d.getDate() + days); return todayKey(d); }
  function recordReview(key, correct) {
    progress.review = progress.review || {};
    var cur = progress.review[key];
    if (correct) {
      if (cur) {
        var lvl = (cur.level || 0) + 1;
        if (lvl >= REVIEW_INTERVALS.length) delete progress.review[key];
        else progress.review[key] = { level: lvl, due: addDaysISO(REVIEW_INTERVALS[lvl]), last: todayKey() };
      }
    } else {
      progress.review[key] = { level: 0, due: addDaysISO(REVIEW_INTERVALS[0]), last: todayKey() };
    }
  }
  function dueReviews() {
    var today = todayKey(), out = [];
    Object.keys(progress.review || {}).forEach(function (k) {
      var r = progress.review[k];
      if (r && r.due && r.due <= today) {
        var p = k.split(':');
        if (p.length === 3) out.push({ key: k, sid: p[0], tid: p[1], idx: parseInt(p[2], 10) });
      }
    });
    return out;
  }
  function sessionSmartMinutes(quizCount, lessonCount) {
    var secPerQ = 75, why = 'the default until you have answered at least 10 questions';
    if (progress.attempts >= 10) {
      var acc = Math.round(progress.correct / progress.attempts * 100);
      secPerQ = Math.max(60, Math.min(120, Math.round(60 * (2 - acc / 100))));
      why = 'your overall accuracy is ' + acc + '%';
    }
    var mins = Math.ceil((quizCount * secPerQ + lessonCount * 180) / 60);
    return { minutes: Math.max(10, Math.min(60, mins)), secPerQ: secPerQ, why: why };
  }
  function viewSession() {
    if (!user) { location.hash = '#/login?next=' + encodeURIComponent('#/session'); return; }
    function topicOf(sid, tid) {
      var s = subjectOf(sid);
      return s ? (s.topics || []).filter(function (x) { return x.id === tid; })[0] : null;
    }
    function buildQueue() {
      var q = [];
      var sugg = suggestNext();
      if (sugg) q.push({ kind: 'lesson', sid: sugg.subjectId, tid: sugg.topicId, title: sugg.topicName, subject: sugg.subjectName, reason: sugg.reason });
      dueReviews().slice(0, 5).forEach(function (d) {
        var t = topicOf(d.sid, d.tid);
        if (!t || !(t.questions || [])[d.idx]) return;
        q.push({ kind: 'quiz', sid: d.sid, tid: d.tid, idx: d.idx, mode: 'Revision' });
      });
      if (sugg) {
        var t2 = topicOf(sugg.subjectId, sugg.topicId);
        if (t2) {
          var added = 0;
          (t2.questions || []).forEach(function (_q, qi2) {
            if (added >= 5) return;
            var key2 = sugg.subjectId + ':' + sugg.topicId + ':' + qi2;
            var already = q.some(function (x) { return x.key === key2; });
            if (!already && progress.answered[key2] == null) {
              q.push({ kind: 'quiz', sid: sugg.subjectId, tid: sugg.topicId, idx: qi2, mode: 'Practice drill' });
              added++;
            }
          });
        }
      }
      q.forEach(function (x, i) { x.key = x.kind === 'quiz' ? x.sid + ':' + x.tid + ':' + x.idx : 'step' + i; });
      return q;
    }
    var QUEUE = buildQueue();
    var ST = { started: false, minutes: 25, left: 1500, step: 0, quizCorrect: 0, quizTotal: 0, timer: 0, timeUp: false, checked: {} };
    function headHtml() {
      return '<div class="mock-head"><strong>Today’s session</strong>' +
        '<span class="small" id="sessStepLabel" style="color:var(--on-stage-muted)">' + (ST.started ? 'Step ' + Math.min(ST.step + 1, QUEUE.length) + ' of ' + QUEUE.length : QUEUE.length + ' steps queued') + '</span>' +
        '<span class="timer mono" id="sessTimer">' + fmtTime(ST.left) + '</span></div>' +
        '<p id="sessTimeNote" class="notice warn" hidden>Time is up for this session — finish this step, then wrap up. Your place is saved either way.</p>';
    }
    function navHtml() {
      return '<div class="actions" style="justify-content:space-between;margin-top:16px">' +
        '<button type="button" class="btn btn-ghost btn-sm" id="sessBack"' + (ST.step === 0 ? ' disabled' : '') + '>Back</button>' +
        '<span style="display:flex;gap:8px"><button type="button" class="btn btn-primary btn-sm" id="sessNextBtn" hidden>Next step</button>' +
        '<button type="button" class="btn btn-quiet btn-sm" id="sessFinishBtn">Finish session</button></span></div>';
    }
    function bindNav() {
      var back = $('#sessBack');
      if (back) back.addEventListener('click', function () { if (ST.step > 0) { ST.step--; renderStep(); } });
      var fin = $('#sessFinishBtn');
      if (fin) fin.addEventListener('click', finishSession);
      var nxt = $('#sessNextBtn');
      if (nxt) nxt.addEventListener('click', function () { ST.step++; renderStep(); });
    }
    function renderSetup() {
      var nQuiz = QUEUE.filter(function (x) { return x.kind === 'quiz'; }).length;
      var nLes = QUEUE.length - nQuiz;
      var smart = sessionSmartMinutes(nQuiz, nLes);
      var dueN = dueReviews().length;
      var listHtml = QUEUE.length ? '<div class="list" style="margin-bottom:16px">' + QUEUE.map(function (x, i) {
        var t = topicOf(x.sid, x.tid);
        var label = x.kind === 'lesson' ? ('Lesson: ' + x.title + ' — ' + x.reason) : (x.mode + ': ' + (t ? t.name : x.tid));
        return '<div class="row-item" style="cursor:default"><span class="step-node" style="width:32px;height:32px;font-size:.9rem">' + (i + 1) + '</span><span class="grow">' + esc(label) + '</span></div>';
      }).join('') + '</div>' : '<p class="muted">Nothing queued right now — everything is complete or nothing is due. Open a subject to keep learning.</p>';
      var html = '<h1>Today’s session</h1><p class="muted" style="max-width:68ch">A short guided session built from where you left off, what is due for revision, and your weakest area. Wrong answers come back tomorrow; correct ones come back in 3, 7, 14 and 30 days.</p>' +
        headHtml() +
        '<div id="sessionBody"><div class="set-card" style="max-width:760px"><h2>Your queue</h2>' +
        '<p class="small muted">' + QUEUE.length + ' steps · ' + nQuiz + ' questions · ' + dueN + ' revision(s) due</p>' + listHtml +
        '<fieldset style="border:0;padding:0;margin:0 0 16px"><legend class="flabel">Session length</legend><div class="sess-chip-row">' +
        '<label class="sess-chip"><input type="radio" name="sessMins" value="smart" checked> Smart Timer</label>' +
        [15, 25, 40, 60].map(function (m) { return '<label class="sess-chip"><input type="radio" name="sessMins" value="' + m + '"> ' + m + ' min</label>'; }).join('') +
        '</div><p class="small muted" id="sessSmartWhy">Smart Timer suggests ' + smart.minutes + ' min — ' + smart.secPerQ + ' seconds per question because ' + smart.why + '. Adaptive suggestion from your past answers, not AI magic.</p></fieldset>' +
        '<p class="actions"><button type="button" class="btn btn-primary" id="sessStart"' + (QUEUE.length ? '' : ' disabled') + '>Start session</button></p></div></div>';
      render(html, 'session');
      var sb = $('#sessStart');
      if (sb) sb.addEventListener('click', function () {
        var sel = document.querySelector('input[name="sessMins"]:checked');
        var v = sel ? sel.value : 'smart';
        ST.minutes = v === 'smart' ? smart.minutes : parseInt(v, 10);
        ST.left = ST.minutes * 60;
        ST.started = true;
        startTimer();
        renderStep();
      });
    }
    function startTimer() {
      ST.timer = every(function () {
        if (ST.left > 0) {
          ST.left--;
          var el = $('#sessTimer');
          if (el) { el.textContent = fmtTime(ST.left); el.classList.toggle('low', ST.left < 60); }
          if (ST.left === 0 && !ST.timeUp) {
            ST.timeUp = true;
            var note = $('#sessTimeNote');
            if (note) note.hidden = false;
          }
        }
      }, 1000);
    }
    function renderStep() {
      var body = $('#sessionBody');
      var labelEl = $('#sessStepLabel');
      if (labelEl) labelEl.textContent = 'Step ' + Math.min(ST.step + 1, QUEUE.length) + ' of ' + QUEUE.length;
      if (!body) return;
      if (ST.step >= QUEUE.length) { finishSession(); return; }
      var step = QUEUE[ST.step];
      if (step.kind === 'lesson') {
        var t = topicOf(step.sid, step.tid);
        var s = subjectOf(step.sid);
        var firstPara = t ? String(t.lesson || '').split(/\n\n+/)[0] : '';
        body.innerHTML = '<div class="set-card" style="max-width:760px"><p class="sugg-kicker">' + esc(step.reason || 'Next lesson') + '</p>' +
          '<h2 style="margin-bottom:4px">' + esc(step.title) + '</h2><p class="muted">' + esc(s ? s.name : '') + '</p>' +
          '<p>' + esc(firstPara) + '</p>' +
          '<p class="actions"><a class="btn btn-ghost" href="#/subjects/' + esc(step.sid) + '/topics/' + esc(step.tid) + '">Open full lesson</a>' +
          '<button type="button" class="btn btn-primary" id="sessDoneBtn">Mark step done</button></p></div>' + navHtml();
        var doneBtn = $('#sessDoneBtn');
        if (doneBtn) doneBtn.addEventListener('click', function () { ST.step++; renderStep(); });
      } else {
        var t2 = topicOf(step.sid, step.tid);
        var q = t2 ? (t2.questions || [])[step.idx] : null;
        if (!q) { ST.step++; renderStep(); return; }
        var key = step.key;
        body.innerHTML = '<fieldset class="opt-set" style="margin-bottom:0;max-width:760px"><legend>' + esc(step.mode) + ' — ' + esc(t2.name) +
          ' <span class="tag alt" style="margin-inline-start:6px">' + esc(q.yearTag || '') + '</span></legend>' +
          '<p class="qstem">' + esc(q.q) + '</p>' +
          q.options.map(function (opt, oi) {
            return '<label class="opt"><input type="radio" name="sessOpt" value="' + oi + '"><span class="letter" aria-hidden="true">' + 'ABCD'[oi] + '</span><span>' + esc(opt) + '</span></label>';
          }).join('') +
          '<div class="feedback-slot" aria-live="polite"></div>' +
          '<div class="actions"><button type="button" class="btn btn-primary btn-sm" id="sessCheck">Check answer</button>' + (q.id ? '<button type="button" class="btn btn-quiet btn-sm" data-report-q="' + esc(q.id) + '" data-report-label="' + esc(t2.name + ' — ' + q.q.slice(0, 80)) + '">Report</button>' : '') + '</div></fieldset>' + navHtml();
        var checkBtn = $('#sessCheck');
        if (checkBtn) checkBtn.addEventListener('click', function () {
          var slot = checkBtn.closest('fieldset').querySelector('.feedback-slot');
          var chosen = app.querySelector('input[name="sessOpt"]:checked');
          if (!chosen) { slot.innerHTML = notice('err', 'Pick an option first, then check.'); return; }
          var ci = parseInt(chosen.value, 10);
          var correct = ci === q.answer;
          if (!ST.checked[key]) {
            ST.checked[key] = true;
            progress.answered[key] = ci;
            progress.attempts += 1;
            if (correct) progress.correct += 1;
            var tk = todayKey();
            progress.activity[tk] = (progress.activity[tk] || 0) + 1;
            recordReview(key, correct);
            saveProgress();
            ST.quizTotal++;
            if (correct) ST.quizCorrect++;
          }
          slot.innerHTML = feedbackHTML(q, ci);
          checkBtn.disabled = true;
          checkBtn.classList.add('is-morphed');
          checkBtn.innerHTML = ICON.check + ' Answer checked';
          $all('input[name="sessOpt"]', checkBtn.closest('fieldset')).forEach(function (r) { r.disabled = true; });
          var nxt = $('#sessNextBtn');
          if (nxt) { nxt.hidden = false; nxt.focus(); }
        });
      }
      bindNav();
      window.scrollTo(0, 0);
    }
    function finishSession() {
      if (ST.timer) { clearInterval(ST.timer); ST.timer = 0; }
      var body = $('#sessionBody');
      var labelEl = $('#sessStepLabel');
      if (labelEl) labelEl.textContent = 'Session complete';
      if (!body) return;
      var used = Math.max(0, ST.minutes * 60 - ST.left);
      var sug = suggestNext();
      body.innerHTML = '<div class="set-card" style="max-width:760px"><h2>Session complete</h2>' +
        '<p class="muted">You used ' + fmtTime(used) + ' of your ' + ST.minutes + '-minute session and answered ' + ST.quizCorrect + ' of ' + ST.quizTotal + ' questions correctly.</p>' +
        '<p class="actions"><a class="btn btn-primary" href="#/">Back home</a><a class="btn btn-ghost" href="#/progress">View progress</a></p></div>' +
        (sug ? suggestionCardHTML(sug) : '');
    }
    renderSetup();
  }

  /* ---------- Report a question (student) ---------- */
  var reportCtx = null;
  function openReportDialog(questionId, label) {
    var d = $('#reportDialog');
    if (!d) {
      d = document.createElement('dialog');
      d.className = 'confirm'; d.id = 'reportDialog';
      d.innerHTML = '<h2>Report this question</h2><p class="muted" id="reportCtxText"></p>' +
        '<div class="field"><label class="flabel" for="reportReason">What looks wrong?</label><textarea class="text-input" id="reportReason" rows="3" placeholder="e.g. The answer key looks wrong, or the question is confusing…"></textarea></div>' +
        '<div id="reportMsg"></div>' +
        '<div class="actions" style="justify-content:flex-end"><button type="button" class="btn btn-ghost btn-sm" data-rclose>Cancel</button><button type="button" class="btn btn-primary btn-sm" id="reportSend">Send report</button></div>';
      document.body.appendChild(d);
      d.querySelector('[data-rclose]').addEventListener('click', function () { d.close(); });
      d.querySelector('#reportSend').addEventListener('click', function () {
        var reason = $('#reportReason').value.trim();
        var msg = $('#reportMsg');
        if (reason.length < 3) { msg.innerHTML = notice('err', 'Please describe the problem briefly.'); return; }
        if (!apiMode || !apiToken()) { msg.innerHTML = notice('warn', 'Sign in to report a question.'); return; }
        var btn = this;
        btn.disabled = true;
        apiFetch('/api/me/reports', { method: 'POST', body: { questionId: reportCtx.questionId, reason: reason } })
          .then(function () {
            msg.innerHTML = notice('ok', 'Thanks — our team will review this question and reply here in your notifications.');
            $('#reportReason').value = '';
            btn.disabled = false;
            setTimeout(function () { d.close(); }, 1100);
          })
          .catch(function (err) {
            btn.disabled = false;
            msg.innerHTML = notice('err', esc(err.message || 'Could not send report.'));
          });
      });
    }
    reportCtx = { questionId: questionId };
    var ct = $('#reportCtxText');
    if (ct) ct.textContent = label || '';
    var m2 = $('#reportMsg');
    if (m2) m2.innerHTML = '';
    if (d.showModal) d.showModal();
  }

  /* ---------- Admin reports queue ---------- */
  function viewAdminReports() {
    if (!guardStaff()) return;
    var curStatus = 'pending';
    var lastReps = [];
    var head = adminHead('Reports', 'Questions flagged by students — review, reply, and flag or dismiss. Students get a notification with your reply.');
    render(adminShell('reports', head +
      '<div id="rpMsg"></div>' +
      '<div class="admin-filters"><div class="field"><label class="flabel" for="rpStatus">Status</label><select class="text-input" id="rpStatus"><option value="pending">Pending</option><option value="all">All reports</option><option value="reviewed">Reviewed</option><option value="dismissed">Dismissed</option></select></div></div>' +
      '<div id="rpList" class="list"><div class="load-note" role="status"><span><span class="spinner-note" aria-hidden="true"></span>Loading reports…</span></div></div>'), 'admin');
    function repStatusTag(st) {
      if (st === 'reviewed') return '<span class="tag ok">Reviewed</span>';
      if (st === 'dismissed') return '<span class="tag flagged">Dismissed</span>';
      return '<span class="tag alt">Pending</span>';
    }
    function loadReports() {
      apiFetch('/api/admin/reports?status=' + encodeURIComponent(curStatus)).then(function (r) {
        lastReps = r.reports || [];
        var list = $('#rpList');
        if (!list) return;
        if (!lastReps.length) {
          list.innerHTML = '<div class="empty-state"><h3>No reports here</h3><p>When students report a question, it will appear here for review.</p></div>';
          return;
        }
        list.innerHTML = lastReps.map(function (rep) {
          var q = rep.question || {};
          var optsHtml = (q.options || []).map(function (o, i) {
            return '<div class="small" style="margin:2px 0"><span class="tag ' + (i === q.answer ? 'ok' : '') + '">' + 'ABCD'[i] + '</span> ' + esc(o) + (i === q.answer ? ' <strong>(keyed)</strong>' : '') + '</div>';
          }).join('');
          var when = '';
          try { when = new Date(rep.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); } catch (e) {}
          return '<div class="q-row" data-rep="' + esc(rep.id) + '">' +
            '<div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start"><p class="q-stem" style="margin:0;flex:1">' + esc(q.q || 'Question unavailable') + '</p>' + repStatusTag(rep.status) + '</div>' +
            optsHtml +
            '<p class="small muted" style="margin:8px 0 0">Reported by <strong>' + esc(rep.reporterName || '') + '</strong>' + (rep.reporterEmail ? ' (' + esc(rep.reporterEmail) + ')' : '') + ' · ' + esc(subjectName(rep.subjectId)) + ' — ' + esc(topicName(rep.subjectId, rep.topicId)) + (when ? ' · ' + when : '') + '</p>' +
            '<div class="notice warn" style="margin:10px 0"><span><strong>Student report:</strong> ' + esc(rep.reason || '') + '</span></div>' +
            (rep.adminNote ? '<p class="small muted"><strong>Your reply:</strong> ' + esc(rep.adminNote) + '</p>' : '') +
            '<div class="field"><label class="flabel" for="note-' + esc(rep.id) + '">Reply to student (optional)</label><input class="text-input" id="note-' + esc(rep.id) + '" placeholder="e.g. You were right — we fixed the answer key."></div>' +
            '<div class="actions"><button type="button" class="btn btn-primary btn-sm" data-rep-act="reviewed">Mark reviewed</button>' +
            '<button type="button" class="btn btn-ghost btn-sm" data-rep-act="dismissed">Dismiss</button>' +
            '<button type="button" class="btn btn-danger-ghost btn-sm" data-rep-act="flagq">Flag question</button>' +
            '<button type="button" class="btn btn-danger-ghost btn-sm" data-rep-act="deleteq">Delete question</button></div></div>';
        }).join('');
      }).catch(function (err) {
        var list2 = $('#rpList');
        if (list2) list2.innerHTML = notice('err', 'Could not load reports: ' + esc(err.message || 'error'));
      });
    }
    var statusSel = $('#rpStatus');
    if (statusSel) statusSel.addEventListener('change', function () { curStatus = this.value; loadReports(); });
    var rpList = $('#rpList');
    if (rpList) rpList.addEventListener('click', async function (ev) {
      var btn = ev.target.closest('[data-rep-act]');
      if (!btn) return;
      var row = btn.closest('[data-rep]');
      var repId = row.getAttribute('data-rep');
      var act = btn.getAttribute('data-rep-act');
      var rep = lastReps.filter(function (x) { return x.id === repId; })[0];
      if (!rep) return;
      var noteEl = document.getElementById('note-' + repId);
      var note = noteEl ? noteEl.value.trim() : '';
      var msg = $('#rpMsg');
      btn.disabled = true;
      try {
        if (act === 'reviewed' || act === 'dismissed') {
          await apiFetch('/api/admin/reports/' + encodeURIComponent(repId), { method: 'PATCH', body: { status: act, adminNote: note } });
        } else if (act === 'flagq') {
          await apiFetch('/api/admin/questions/' + encodeURIComponent(rep.questionId), { method: 'PATCH', body: { status: 'flagged', flagReason: 'Student report: ' + (rep.reason || '') } });
          await apiFetch('/api/admin/reports/' + encodeURIComponent(repId), { method: 'PATCH', body: { status: 'reviewed', adminNote: note || 'We flagged this question for fixing. Thanks for reporting it.' } });
        } else if (act === 'deleteq') {
          if (!btn.dataset.armed) {
            btn.dataset.armed = '1'; btn.textContent = 'Click again to delete question'; btn.classList.add('armed'); btn.disabled = false;
            setTimeout(function () { if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = 'Delete question'; btn.classList.remove('armed'); } }, 3000);
            return;
          }
          await apiFetch('/api/admin/questions/' + encodeURIComponent(rep.questionId), { method: 'DELETE' });
          await apiFetch('/api/admin/reports/' + encodeURIComponent(repId), { method: 'PATCH', body: { status: 'reviewed', adminNote: note || 'We removed this question. Thanks for reporting it.' } });
        }
        if (msg) msg.innerHTML = notice('ok', 'Done — the student has been notified.');
        loadReports();
      } catch (err) {
        btn.disabled = false;
        if (msg) msg.innerHTML = notice('err', 'Action failed: ' + esc(err.message || 'error'));
      }
    });
    loadReports();
  }

  /* ---------- Lesson help chat (teachers + AI tutor) ---------- */
  var chatAttIndex = {};
  var chatAttUrls = {};
  function inlineMd(s) {
    return s.replace(/`([^`\n]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[\s(])\*([^\s*\n](?:[^*\n]*[^\s*\n])?)\*(?=$|[\s).,!?:;])/g, '$1<em>$2</em>');
  }
  function chatTextHTML(body) {
    var lines = esc(body || '').split('\n');
    var html = '', inList = false;
    function closeList() { if (inList) { html += '</ul>'; inList = false; } }
    lines.forEach(function (line) {
      var h = line.match(/^\s*#{1,3}\s+(.*)$/);
      if (h) { closeList(); html += '<span class="ai-h">' + inlineMd(h[1]) + '</span><br>'; return; }
      var b = line.match(/^\s*(?:[-•])\s+(.*)$/);
      if (b) {
        if (!inList) { html += '<ul class="ai-ul">'; inList = true; }
        html += '<li>' + inlineMd(b[1]) + '</li>';
        return;
      }
      closeList();
      html += inlineMd(line) + '<br>';
    });
    closeList();
    return html;
  }
  function chatFmtSize(n) {
    if (!n && n !== 0) return '';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return Math.round(n / 1024) + ' KB';
    return (n / (1024 * 1024)).toFixed(1) + ' MB';
  }
  function chatTime(iso) {
    try {
      var d = new Date(iso);
      var today = new Date().toDateString();
      if (d.toDateString() === today) return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
      return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    } catch (e) { return ''; }
  }
  function chatAgo(iso) {
    if (!iso) return 'Not seen yet';
    var mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (!Number.isFinite(mins) || mins < 1) return 'Active just now';
    if (mins < 60) return 'Last active ' + mins + ' min ago';
    var hrs = Math.round(mins / 60);
    if (hrs < 24) return 'Last active ' + hrs + ' h ago';
    return 'Last active ' + Math.round(hrs / 24) + ' d ago';
  }
  function chatInitials(name) {
    return (name || '?').split(/\s+/).map(function (w) { return w[0] || ''; }).slice(0, 2).join('').toUpperCase();
  }
  function chatAttUrl(att) {
    if (chatAttUrls[att.id]) return Promise.resolve(chatAttUrls[att.id]);
    return apiFetchBlob(att.url, att.kind === 'video' ? 120000 : 30000).then(function (blob) {
      var u = URL.createObjectURL(blob);
      chatAttUrls[att.id] = u;
      return u;
    });
  }
  function loadChatImages(scope) {
    if (!scope) return;
    $all('[data-att-img]', scope).forEach(function (img) {
      var id = img.getAttribute('data-att-img');
      var att = chatAttIndex[id];
      if (!att || img.src) return;
      chatAttUrl(att).then(function (u) { img.src = u; }).catch(function () { img.alt = 'Could not load this image'; });
    });
  }
  function chatVideoCardHTML(video, title) {
    if (!video || !video.src) return '';
    var thumb = video.poster ? '<img src="' + esc(video.poster) + '" alt="">' : '<span class="chat-video-noimg">' + ICON.play + '</span>';
    return '<div class="chat-video-card" data-chat-video="' + esc(video.src) + '">' +
      '<button type="button" class="chat-video-thumb" data-chat-video-btn aria-label="Expand and play the lesson video for ' + esc(title || 'this lesson') + '">' + thumb +
      '<span class="chat-video-play">' + ICON.play + '</span>' +
      '<span class="chat-video-meta"><strong>Lesson video</strong> · ' + esc(title || '') + (video.durationSec ? ' · ' + fmtTime(Math.round(video.durationSec)) : '') + '<span class="small">Tap to expand and watch</span></span></button></div>';
  }
  function ensureChatLightbox() {
    var d = $('#chatLightbox');
    if (d) return d;
    d = document.createElement('dialog');
    d.id = 'chatLightbox';
    d.className = 'confirm chat-lightbox';
    d.innerHTML = '<h2>Attached image</h2><img id="chatLightImg" alt="Attached image" style="max-width:100%;border-radius:12px"><div class="actions" style="justify-content:flex-end;margin-top:12px"><button type="button" class="btn btn-ghost btn-sm" id="chatLightClose">Close</button></div>';
    document.body.appendChild(d);
    d.querySelector('#chatLightClose').addEventListener('click', function () { d.close(); });
    return d;
  }
  function chatBubbleHTML(msg, side, thread) {
    var mine = side === 'student' ? msg.senderRole === 'student' : msg.senderRole === 'teacher';
    var cls = 'chat-msg' + (mine ? ' mine' : ' theirs') + (msg.senderRole === 'ai' ? ' ai' : '');
    var who = msg.senderRole === 'ai' ? 'AI tutor' : (mine ? 'You' : (side === 'student' ? 'Your teacher' : 'Student'));
    var attHtml = '';
    var att = msg.attachment || null;
    if (att) {
      chatAttIndex[att.id] = att;
      var nm = esc(att.name || 'file') + ' · ' + chatFmtSize(att.size);
      if (att.kind === 'image') {
        attHtml = '<button type="button" class="chat-att chat-att-img" data-att-open="' + esc(att.id) + '" data-kind="image" aria-label="Open attached image ' + esc(att.name || '') + '"><img data-att-img="' + esc(att.id) + '" alt="Attached image"><span class="chat-att-name">' + ICON.clip + ' ' + nm + '</span></button>';
      } else if (att.kind === 'video') {
        attHtml = '<div class="chat-att"><button type="button" class="btn btn-ghost btn-sm" data-att-open="' + esc(att.id) + '" data-kind="video">' + ICON.play + ' Play video <span class="muted">' + nm + '</span></button></div>';
      } else {
        attHtml = '<div class="chat-att"><button type="button" class="btn btn-ghost btn-sm" data-att-open="' + esc(att.id) + '" data-kind="doc">' + ICON.download + ' Open file <span class="muted">' + nm + '</span></button></div>';
      }
    }
    var bodyText = msg.body || '';
    var quizHtml = '';
    if (msg.senderRole === 'ai' && bodyText) {
      var qm = bodyText.match(/```quiz\s*([\s\S]*?)```/);
      if (qm) {
        try {
          var qz = JSON.parse(qm[1].trim());
          if (qz && qz.q && Array.isArray(qz.options) && qz.options.length) {
            bodyText = (bodyText.slice(0, qm.index) + bodyText.slice(qm.index + qm[0].length)).trim();
            quizHtml = '<div class="chat-quiz"><p><strong>' + esc(qz.q) + '</strong></p>' + qz.options.map(function (op, oi) { return '<button type="button" class="btn btn-ghost btn-sm chat-quiz-opt" data-quiz-idx="' + oi + '" data-quiz-answer="' + (typeof qz.answer === 'number' ? qz.answer : 0) + '"><span class="letter">' + 'ABCD'[oi] + '</span> ' + esc(op) + '</button>'; }).join('') + (qz.explain ? '<p class="small muted chat-quiz-explain" hidden>' + esc(qz.explain) + '</p>' : '') + '</div>';
          }
        } catch (e) {}
      }
    }
    var svgHtml = '';
    if (msg.senderRole === 'ai' && bodyText) {
      var sm = bodyText.match(/```svg\s*([\s\S]*?)```/);
      if (sm && sm[1].trim().startsWith('<svg')) {
        bodyText = (bodyText.slice(0, sm.index) + bodyText.slice(sm.index + sm[0].length)).trim();
        var svgClean = sm[1].replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '').replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '').replace(/href\s*=\s*(["'])\s*javascript:[^"]*\1/gi, '');
        svgHtml = '<div class="chat-diagram">' + svgClean + '</div>';
      }
    }
    var thinkHtml = msg.thinking ? '<details class="chat-thinking"><summary>Thinking</summary><div class="small muted">' + esc(msg.thinking) + '</div></details>' : '';
    var sourcesHtml = (msg.sources && msg.sources.length) ? '<div class="chat-sources small muted">Sources: ' + msg.sources.map(function (sr) { return '<a href="' + esc(sr.url) + '" target="_blank" rel="noopener">' + esc(sr.title || sr.url) + '</a>'; }).join(' · ') + '</div>' : '';
    var videoHtml = msg.senderRole === 'ai' && thread && thread.video ? chatVideoCardHTML(thread.video, thread.topicName) : '';
    var modeChip = msg.aiMode === 'review' ? '<span class="tag alt chat-mode-chip">Step-by-step review</span>' : '';
    return '<div class="' + cls + '"><div class="chat-who">' + who + modeChip + '</div>' + videoHtml +
      (bodyText ? '<div class="chat-body">' + chatTextHTML(bodyText) + '</div>' : '') + quizHtml + svgHtml + thinkHtml + sourcesHtml + attHtml +
      (msg.senderRole === 'ai' ? '<div><button type="button" class="btn btn-ghost btn-sm" data-speak-btn>▶ Listen</button></div>' : '') + '<div class="chat-time">' + chatTime(msg.createdAt) + '</div></div>';
  }
  function mountChatPane(wrap, thread, opts) {
    opts = opts || {};
    var side = opts.side || 'student';
    var currentThread = thread;
    var pendingFile = null;
    var sending = false;
    var contextQuestionId = opts.contextQuestionId || null;
    var canReply = opts.canReply !== false;
    var isAiThread = currentThread.mode === 'ai';
    var placeholder = isAiThread
      ? (opts.aiMode === 'review' ? 'Ask a follow-up about this answer…' : 'I do not understand… (AI will explain with a different example)')
      : (side === 'student' ? 'Type your message…' : 'Reply to the student…');
    wrap.innerHTML = '<section class="chat-pane" aria-label="Conversation">' +
      '<div class="chat-head"><div><h2>' + esc(opts.title || 'Conversation') + '</h2>' + (opts.subtitle ? '<p class="muted small" style="margin:2px 0 0">' + esc(opts.subtitle) + '</p>' : '') + '</div>' +
      (currentThread.video ? '<span class="tag ok">Lesson video pinned</span>' : '') + (isAiThread ? '<label class="small" style="margin-inline-start:8px">Model <select id="chatModelSel" class="text-input" style="width:auto;display:inline-block;padding:4px 8px" aria-label="AI tutor model"></select></label>' : '') + '</div>' +
      (currentThread.video ? '<div class="chat-pane-video">' + chatVideoCardHTML(currentThread.video, currentThread.topicName) + '</div>' : '') +
      (opts.contextLabel ? '<div class="chat-context"><span><strong>About this exercise:</strong> ' + esc(opts.contextLabel) + '</span><button type="button" class="btn btn-quiet btn-sm chat-ctx-x" aria-label="Clear exercise context">' + ICON.x + '</button></div>' : '') +
      '<div class="chat-msgs" role="log" aria-live="polite"></div>' +
      '<div class="chat-errbar" hidden></div>' +
      (canReply
        ? '<form class="chat-composer"><label class="btn btn-ghost btn-sm chat-attach-btn" for="chatFileInput">' + ICON.clip + ' Attach</label>' +
          '<input type="file" id="chatFileInput" hidden accept="image/*,video/mp4,video/webm,.pdf,.txt,.md,.csv,.doc,.docx">' +
          '<textarea class="text-input chat-text" rows="2" maxlength="2000" placeholder="' + esc(placeholder) + '" aria-label="Message"></textarea>' +
          '<button type="submit" class="btn btn-primary chat-send">' + ICON.send + ' Send</button></form>' +
          '<div class="chat-attach-chip" hidden></div>'
        : '<p class="muted small" style="padding:12px 16px;margin:0">You can read this conversation. Replies are turned off here.</p>') +
      '</section>';
    var msgsEl = $('.chat-msgs', wrap);
    var chatStickBottom = true;
    msgsEl.addEventListener('scroll', function () { chatStickBottom = (msgsEl.scrollHeight - msgsEl.scrollTop - msgsEl.clientHeight) < 140; });
    msgsEl.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('.chat-quiz-opt') : null;
      if (!b) return;
      var qw = b.closest('.chat-quiz');
      if (!qw || qw.getAttribute('data-done')) return;
      qw.setAttribute('data-done', '1');
      var ans = parseInt(b.getAttribute('data-quiz-answer'), 10);
      var picked = parseInt(b.getAttribute('data-quiz-idx'), 10);
      $all('.chat-quiz-opt', qw).forEach(function (o) {
        o.disabled = true;
        var oi = parseInt(o.getAttribute('data-quiz-idx'), 10);
        if (oi === ans) o.classList.add('ok');
        else if (oi === picked) o.classList.add('err');
      });
      var ex = $('.chat-quiz-explain', qw);
      if (ex) ex.hidden = false;
    });
    function currentAiModel() { try { return localStorage.getItem('scienceprep_tutor_model_v1') || ''; } catch (e) { return ''; } }
    var modelSel = $('#chatModelSel', wrap);
    if (modelSel) {
      var fillModels = function (list, current) {
        var chosen = currentAiModel() || current || '';
        modelSel.innerHTML = list.map(function (m) { return '<option value="' + esc(m.id) + '"' + (m.id === chosen ? ' selected' : '') + '>' + esc(m.label || m.id) + '</option>'; }).join('');
      };
      fillModels([{ id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B' }, { id: 'openai/gpt-oss-20b', label: 'GPT-OSS 20B' }, { id: 'qwen/qwen3.8-27b', label: 'Qwen 3.8 27B' }, { id: 'allam-2-7b', label: 'Allam 2 7B' }], 'openai/gpt-oss-120b');
      apiFetch('/api/me/ai-models').then(function (r) { if (r && r.models) fillModels(r.models, r.current); }).catch(function () {});
      modelSel.addEventListener('change', function () { try { localStorage.setItem('scienceprep_tutor_model_v1', modelSel.value); } catch (e) {} });
    }
    var errEl = $('.chat-errbar', wrap);
    var form = $('.chat-composer', wrap);
    var ta = $('.chat-text', wrap);
    var sendBtn = $('.chat-send', wrap);
    var fileInput = $('#chatFileInput', wrap);
    var chipEl = $('.chat-attach-chip', wrap);
    var ctxX = $('.chat-ctx-x', wrap);
    if (ctxX) ctxX.addEventListener('click', function () {
      contextQuestionId = null;
      var c = $('.chat-context', wrap);
      if (c) c.remove();
    });
    function renderMsgs() {
      var list = currentThread.messages || [];
      msgsEl.innerHTML = list.length ? list.map(function (m) { return chatBubbleHTML(m, side, currentThread); }).join('') :
        '<p class="muted small" style="margin:0">No messages yet — say hello below.</p>';
      loadChatImages(wrap);
      if (chatStickBottom) msgsEl.scrollTop = msgsEl.scrollHeight;
      $all('[data-speak-btn]', msgsEl).forEach(function (b) {
        b.addEventListener('click', function () {
          try {
            if (window.speechSynthesis && window.speechSynthesis.speaking) { window.speechSynthesis.cancel(); return; }
            var btns = $all('[data-speak-btn]', msgsEl);
            var aiMsgs = (currentThread.messages || []).filter(function (mm) { return mm.senderRole === 'ai'; });
            var target = aiMsgs[btns.indexOf(b)];
            if (!target) return;
            var cleanText = String(target.body || '').replace(/```quiz[\s\S]*?```/g, '').replace(/```svg[\s\S]*?```/g, '').replace(/\*\*/g, '').slice(0, 800);
            var u = new SpeechSynthesisUtterance(cleanText);
            window.speechSynthesis.speak(u);
          } catch (e) {}
        });
      });
    }
    function showErr(text, canRetryAi) {
      if (!errEl) return;
      errEl.hidden = false;
      errEl.innerHTML = notice('err', esc(text) + (canRetryAi ? ' <button type="button" class="btn btn-ghost btn-sm chat-ai-retry">Retry AI reply</button>' : ''));
      var rb = $('.chat-ai-retry', errEl);
      if (rb) rb.addEventListener('click', function () {
        rb.disabled = true;
        errEl.hidden = true;
        apiFetch('/api/chat/threads/' + encodeURIComponent(currentThread.id) + '/ai-reply', {
          method: 'POST', body: { contextQuestionId: contextQuestionId, aiMode: opts.aiMode || 'learn', aiModel: currentAiModel() || undefined }, timeout: 90000
        }).then(function (r) {
          currentThread = r.thread;
          renderMsgs();
          if (r.aiError) showErr(r.aiError, true);
          if (opts.onChanged) opts.onChanged(currentThread);
        }).catch(function (err) { showErr(err.message || 'AI reply failed.', true); });
      });
    }
    function hideErr() { if (errEl) { errEl.hidden = true; errEl.innerHTML = ''; } }
    function clearPending() {
      pendingFile = null;
      if (fileInput) fileInput.value = '';
      if (chipEl) { chipEl.hidden = true; chipEl.innerHTML = ''; }
    }
    function sendStreamRaw(payload, typingEl) {
      var st = { thinking: '', body: '', research: [] };
      function paintStream() {
        if (!typingEl) return;
        var html = '<div class="chat-who">AI tutor</div>';
        st.research.forEach(function (r) { html += '<div class="small muted">' + esc(r) + '</div>'; });
        if (st.thinking) html += '<div class="small muted" style="font-style:italic">' + esc(st.thinking) + '</div>';
        html += '<div class="chat-body">' + (st.body ? chatTextHTML(st.body.replace(/```quiz[\s\S]*$/, '')) : '<span class="muted small">Thinking…</span>') + '</div>';
        typingEl.innerHTML = html;
        if (chatStickBottom) msgsEl.scrollTop = msgsEl.scrollHeight;
      }
      return (async function () {
        var token = '';
        try { token = (typeof apiToken === 'function') ? apiToken() : ''; } catch (e) {}
        if (!token) { try { token = localStorage.getItem('scienceprep_token_v1') || ''; } catch (e) {} }
        var res = await fetch('/api/chat/threads/' + encodeURIComponent(currentThread.id) + '/stream', {
          method: 'POST',
          headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}),
          body: JSON.stringify(payload)
        });
        if (!res.ok || !res.body) throw new Error('stream-unavailable');
        var reader = res.body.getReader();
        var dec = new TextDecoder();
        var buf = '', finalThread = null, streamErr = null, saw = false;
        while (true) {
          var piece = await reader.read();
          if (piece.done) break;
          buf += dec.decode(piece.value, { stream: true });
          var idx;
          while ((idx = buf.indexOf('\n')) >= 0) {
            var line = buf.slice(0, idx).trim();
            buf = buf.slice(idx + 1);
            if (!line.startsWith('data:')) continue;
            var ev;
            try { ev = JSON.parse(line.slice(5).trim()); } catch (e) { continue; }
            saw = true;
            if (ev.type === 'thinking') { st.thinking += ev.text || ''; paintStream(); }
            else if (ev.type === 'delta') { st.body += ev.text || ''; paintStream(); }
            else if (ev.type === 'research') { st.research.push(ev.text || 'Researching…'); paintStream(); }
            else if (ev.type === 'screenshot') { st.research.push('Captured a source screenshot'); paintStream(); }
            else if (ev.type === 'done') finalThread = ev.thread;
            else if (ev.type === 'error') streamErr = ev.message;
          }
        }
        if (finalThread) return { thread: finalThread, aiError: null };
        if (saw) {
          try {
            var fresh = await apiFetch('/api/chat/threads/' + encodeURIComponent(currentThread.id));
            return { thread: fresh.thread || fresh, aiError: streamErr || 'AI reply failed.' };
          } catch (e) { throw new Error(streamErr || 'AI reply failed.'); }
        }
        throw new Error('stream-unavailable');
      })();
    }
    function sendNow(textOverride) {
      if (sending) return Promise.resolve();
      var text = (textOverride != null ? textOverride : (ta ? ta.value.trim() : '')).slice(0, 2000);
      if (!text && !pendingFile) return Promise.resolve();
      if (!textOverride && ta) ta.value = '';
      sending = true;
      hideErr();
      var oldBtn = sendBtn ? sendBtn.innerHTML : '';
      if (sendBtn) { sendBtn.disabled = true; sendBtn.innerHTML = 'Sending…'; }
      var typing = null;
      if (isAiThread) {
        typing = document.createElement('div');
        typing.className = 'chat-msg theirs ai';
        typing.innerHTML = '<div class="chat-who">AI tutor</div><div class="small muted">' + (opts.aiMode === 'review' ? 'Preparing your detailed step-by-step explanation…' : 'Preparing an explanation with a different example…') + '</div>';
        msgsEl.appendChild(typing);
        msgsEl.scrollTop = msgsEl.scrollHeight;
      }
      var payload = {
        body: text,
        attachment: pendingFile ? { name: pendingFile.name, mime: pendingFile.mime, dataUrl: pendingFile.dataUrl } : null,
        contextQuestionId: contextQuestionId,
        aiMode: opts.aiMode === 'review' ? 'review' : 'learn',
        aiModel: currentAiModel() || undefined
      };
      clearPending();
      return (isAiThread ? sendStreamRaw(payload, typing) : apiFetch('/api/chat/threads/' + encodeURIComponent(currentThread.id) + '/messages', { method: 'POST', body: payload, timeout: 90000 }))
        .then(function (r) {
          currentThread = r.thread;
          renderMsgs();
          if (r.aiError) showErr(r.aiError, true);
          if (opts.onChanged) opts.onChanged(currentThread);
        })
        .catch(function (err) {
          renderMsgs();
          showErr(err.message || 'Could not send that message.', isAiThread);
        })
        .then(function () {
          sending = false;
          if (sendBtn) { sendBtn.disabled = false; sendBtn.innerHTML = oldBtn; }
          if (ta) ta.focus();
        });
    }
    if (form) form.addEventListener('submit', function (ev) { ev.preventDefault(); sendNow(null); });
    if (fileInput) fileInput.addEventListener('change', function () {
      var f = fileInput.files && fileInput.files[0];
      if (!f) return;
      var isVideo = (f.type || '').indexOf('video/') === 0;
      var max = isVideo ? 8 * 1024 * 1024 : 4 * 1024 * 1024;
      if (f.size > max) {
        showErr(isVideo ? 'That video is bigger than 8 MB — please trim it or send a picture instead.' : 'That file is bigger than 4 MB — please send a smaller one.', false);
        fileInput.value = '';
        return;
      }
      var reader = new FileReader();
      reader.onload = function () {
        pendingFile = { name: f.name, mime: f.type || 'application/octet-stream', dataUrl: String(reader.result || ''), size: f.size };
        if (chipEl) {
          chipEl.hidden = false;
          chipEl.innerHTML = '<span>' + ICON.clip + ' ' + esc(f.name) + ' · ' + chatFmtSize(f.size) + '</span><button type="button" class="btn btn-quiet btn-sm chat-chip-x" aria-label="Remove attachment">' + ICON.x + '</button>';
          var xb = $('.chat-chip-x', chipEl);
          if (xb) xb.addEventListener('click', clearPending);
        }
      };
      reader.readAsDataURL(f);
    });
    wrap.addEventListener('click', function (ev) {
      var vb = ev.target.closest ? ev.target.closest('[data-chat-video-btn]') : null;
      if (vb) {
        var card = vb.closest('[data-chat-video]');
        var img = card ? $('img', card) : null;
        var poster = img ? img.getAttribute('src') : '';
        if (card) card.innerHTML = '<video controls autoplay playsinline src="' + esc(card.getAttribute('data-chat-video')) + '"' + (poster ? ' poster="' + esc(poster) + '"' : '') + ' aria-label="Lesson video"></video>';
        return;
      }
      var ob = ev.target.closest ? ev.target.closest('[data-att-open]') : null;
      if (!ob) return;
      var att = chatAttIndex[ob.getAttribute('data-att-open')];
      if (!att) return;
      chatAttUrl(att).then(function (u) {
        if (att.kind === 'image') {
          var dlg = ensureChatLightbox();
          var li = $('#chatLightImg');
          if (li) li.src = u;
          if (dlg && !dlg.open && dlg.showModal) dlg.showModal();
        } else if (att.kind === 'video') {
          var holder = ob.closest('.chat-att');
          if (holder) holder.innerHTML = '<video controls autoplay playsinline src="' + esc(u) + '" aria-label="Attached video"></video>';
        } else {
          var a = document.createElement('a');
          a.href = u;
          a.download = att.name || 'file';
          a.target = '_blank';
          a.rel = 'noopener';
          document.body.appendChild(a);
          a.click();
          a.remove();
        }
      }).catch(function () { showErr('Could not load that attachment right now.', false); });
    });
    renderMsgs();
    every(function () {
      if (sending || !document.body.contains(wrap)) return;
      apiFetch('/api/chat/threads/' + encodeURIComponent(currentThread.id)).then(function (r) {
        if (r.thread && (r.thread.messages || []).length !== (currentThread.messages || []).length) {
          currentThread = r.thread;
          renderMsgs();
          if (opts.onChanged) opts.onChanged(currentThread);
        }
      }).catch(function () {});
    }, 6000);
    if (opts.autoText) setTimeout(function () { sendNow(opts.autoText); }, 350);
    return { getThread: function () { return currentThread; } };
  }
  function findQuestionText(qid) {
    if (!qid) return '';
    var found = '';
    Object.keys(DATA.subjects || {}).forEach(function (sid) {
      (DATA.subjects[sid].topics || []).forEach(function (t) {
        (t.questions || []).forEach(function (q) { if (q.id === qid) found = q.q; });
      });
    });
    return found ? found.slice(0, 160) : '';
  }
  function chatThreadTitle(t) {
    return t.mode === 'ai' ? ('AI tutor' + (t.topicName ? ' — ' + t.topicName : '')) : ((t.teacherName || 'Teacher') + (t.topicName ? ' — ' + t.topicName : ''));
  }
  function chatThreadSub(t) {
    var parts = [];
    if (t.subjectName) parts.push(t.subjectName);
    if (t.mode === 'ai') parts.push('different-example explanations');
    else if (t.teacherOnline) parts.push('teacher online now');
    if (t.topicName) parts.push(t.topicName);
    return parts.join(' · ');
  }
  function viewChat(qs) {
    if (!user) {
      render('<div class="empty-state"><h1>Sign in to use lesson help chat</h1><p>Chat with your teacher or ask the AI tutor after a lesson — sign in first so teachers can reply to you.</p><p class="actions" style="justify-content:center"><a class="btn btn-primary" href="#/login">Log in</a><a class="btn btn-ghost" href="#/signup">Create account</a></p></div>', 'chat');
      return;
    }
    if (!apiMode || !apiToken()) {
      render('<h1>Lesson help chat</h1>' + notice('err', 'Chat needs the SciencePrep server. It is not connected right now — please check back shortly.') + '<p><a class="btn btn-primary" href="#/">Back home</a></p>', 'chat');
      return;
    }
    var initSubject = qs.get('subject') || '';
    var initTopic = qs.get('topic') || '';
    var ctxQ = qs.get('q') || '';
    var aiMode = qs.get('mode') === 'review' ? 'review' : 'learn';
    var auto = qs.get('auto') === '1';
    var contextLabel = findQuestionText(ctxQ);
    var subjectOpts = Object.keys(DATA.subjects).map(function (sid) {
      return '<option value="' + esc(sid) + '"' + (sid === initSubject ? ' selected' : '') + '>' + esc(DATA.subjects[sid].name) + '</option>';
    }).join('');
    if (!initSubject) subjectOpts = Object.keys(DATA.subjects).map(function (sid, i) {
      return '<option value="' + esc(sid) + '"' + (i === 0 ? ' selected' : '') + '>' + esc(DATA.subjects[sid].name) + '</option>';
    }).join('');
    var html = '<h1>Lesson help chat</h1>' +
      '<p class="muted" style="margin-top:0;max-width:65ch">Stuck after a lesson? Message a teacher, or ask the AI tutor — it explains with a <strong>different example</strong> and will not solve your exercise for you. Attach a photo of your working, a document, or a short video.</p>' +
      '<div class="chat-layout"><div class="chat-side">' +
      '<div class="chat-card"><h3>' + ICON.spark + ' Ask AI about a lesson</h3>' +
      '<p class="muted small">The AI gets the lesson and the exercise, then teaches the idea with a fresh example. The lesson video stays pinned at the top.</p><div id="chatAiMsg"></div>' +
      '<div class="field"><label class="flabel" for="chatAiSubject">Subject</label><select class="text-input" id="chatAiSubject">' + subjectOpts + '</select></div>' +
      '<div class="field"><label class="flabel" for="chatAiTopic">Lesson</label><select class="text-input" id="chatAiTopic"></select></div>' +
      '<button type="button" class="btn btn-primary btn-sm" id="chatAiOpen">Ask AI about this lesson</button></div>' +
      '<div class="chat-card"><h3>Your teachers</h3><div id="chatTeachers"><div class="load-note" role="status"><span><span class="spinner-note" aria-hidden="true"></span>Loading teachers…</span></div></div></div>' +
      '<div class="chat-card"><h3>Your conversations</h3><div id="chatThreadList"><div class="load-note" role="status"><span><span class="spinner-note" aria-hidden="true"></span>Loading…</span></div></div></div>' +
      '</div><div class="chat-main" id="chatPaneWrap"><div class="empty-state"><h3>Choose AI or a teacher</h3><p>Pick a teacher on the left, or ask the AI tutor about the lesson you just finished.</p></div></div></div>';
    render(html, 'chat');
    var subjectSel = $('#chatAiSubject'), topicSel = $('#chatAiTopic');
    fillTopicSelect(topicSel, subjectSel.value, initTopic);
    subjectSel.addEventListener('change', function () { fillTopicSelect(topicSel, this.value, ''); });
    function openPane(thread, extraOpts) {
      var wrap = $('#chatPaneWrap');
      if (!wrap) return;
      wrap.innerHTML = '<div id="chatMount"></div>';
      var mount = $('#chatMount', wrap);
      var o = Object.assign({
        side: 'student', title: chatThreadTitle(thread), subtitle: chatThreadSub(thread),
        onChanged: function () { loadThreads(); }
      }, extraOpts || {});
      mountChatPane(mount, thread, o);
      if (window.innerWidth < 900) wrap.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
    }
    function openAiThread(fromLink) {
      var sid = subjectSel.value, tid = topicSel.value;
      var msgEl = $('#chatAiMsg');
      if (!tid || tid === 'all') { if (msgEl) msgEl.innerHTML = notice('err', 'Choose a lesson first.'); return; }
      apiFetch('/api/chat/threads', { method: 'POST', body: { mode: 'ai', subjectId: sid, topicId: tid } }).then(function (r) {
        var autoText = null;
        if (auto && ctxQ) {
          var key = 'scienceprep_ai_auto_' + r.thread.id + '_' + ctxQ;
          var done = false;
          try { done = !!sessionStorage.getItem(key); if (!done) sessionStorage.setItem(key, '1'); } catch (e) {}
          if (!done) autoText = aiMode === 'review'
            ? 'Please give me a detailed step-by-step explanation for this answer.'
            : 'I do not understand this exercise. Please explain the idea with a different example.';
        }
        openPane(r.thread, {
          contextQuestionId: ctxQ || null,
          contextLabel: ctxQ ? contextLabel : '',
          aiMode: aiMode,
          autoText: autoText
        });
      }).catch(function (err) { if (msgEl) msgEl.innerHTML = notice('err', esc(err.message || 'Could not open AI chat.')); });
    }
    var aiBtn2 = $('#chatAiOpen');
    if (aiBtn2) aiBtn2.addEventListener('click', function () { openAiThread(false); });
    function loadTeachers() {
      var box = $('#chatTeachers');
      if (!box) return;
      apiFetch('/api/teachers').then(function (r) {
        var list = r.teachers || [];
        if (!list.length) { box.innerHTML = '<p class="muted small">No teacher accounts yet. The AI tutor above can still help.</p>'; return; }
        box.innerHTML = list.map(function (t) {
          var av = t.avatar ? '<img class="chat-avatar" src="' + esc(t.avatar) + '" alt="">' : '<span class="avatar chat-avatar" aria-hidden="true">' + chatInitials(t.name) + '</span>';
          var presence = t.online ? '<span class="tag ok">Online now</span>' : '<span class="tag alt">Offline</span>';
          return '<button type="button" class="chat-teacher" data-teacher="' + esc(t.id) + '">' + av +
            '<span class="grow"><strong>' + esc(t.name) + '</strong><br><span class="muted small">' +  (t.role === 'admin' ? 'Admin' : 'Teacher') + ' · ' + chatAgo(t.lastActiveAt) + '</span></span>' + presence + '</button>';
        }).join('');
      }).catch(function () { box.innerHTML = '<p class="muted small">Could not load teachers right now.</p>'; });
    }
    function loadThreads() {
      var box = $('#chatThreadList');
      if (!box) return;
      apiFetch('/api/chat/threads').then(function (r) {
        var list = (r.threads || []).filter(function (t) { return t.studentId === user.id; });
        if (!list.length) { box.innerHTML = '<p class="muted small">No conversations yet. Ask AI or message a teacher to start one.</p>'; return; }
        box.innerHTML = list.map(function (t) {
          var last = t.lastMessage;
          var preview = last ? (last.body || (last.hasAttachment ? 'Sent a file' : '')) : 'No messages yet';
          return '<button type="button" class="chat-list-row" data-thread="' + esc(t.id) + '"><span class="grow"><strong>' + esc(chatThreadTitle(t)) + '</strong><br><span class="muted small">' + esc(preview.slice(0, 90)) + (typeof t.messageCount === 'number' ? ' · ' + t.messageCount + ' messages' : '') + '</span></span>' +
            (t.unread > 0 ? '<span class="tag warn">' + t.unread + ' new</span>' : '') + '</button>';
        }).join('');
      }).catch(function () { box.innerHTML = '<p class="muted small">Could not load conversations.</p>'; });
    }
    var teachersBox = $('#chatTeachers');
    if (teachersBox) teachersBox.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-teacher]') : null;
      if (!b) return;
      var sid = subjectSel.value, tid = topicSel.value;
      var validTopic = tid && tid !== 'all';
      apiFetch('/api/chat/threads', {
        method: 'POST',
        body: { mode: 'teacher', teacherId: b.getAttribute('data-teacher'), subjectId: validTopic ? sid : '', topicId: validTopic ? tid : '' }
      }).then(function (r) { openPane(r.thread, {}); loadThreads(); }).catch(function () {});
    });
    var threadBox = $('#chatThreadList');
    if (threadBox) threadBox.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-thread]') : null;
      if (!b) return;
      apiFetch('/api/chat/threads/' + encodeURIComponent(b.getAttribute('data-thread'))).then(function (r) {
        openPane(r.thread, {});
      }).catch(function () {});
    });
    loadTeachers();
    loadThreads();
    if (ctxQ && initTopic) openAiThread(true);
  }
  function viewAdminChats() {
    if (!guardStaff()) return;
    var head = adminHead('Chats', 'Messages students send after lessons. Reply below — the student gets a notification straight away. Attachments (photos, documents, videos) open in the conversation.');
    render(adminShell('chats', head +
      '<div class="chat-layout"><div class="chat-side"><div class="chat-card"><h3>Conversations</h3><div id="admChatList"><div class="load-note" role="status"><span><span class="spinner-note" aria-hidden="true"></span>Loading conversations…</span></div></div></div></div>' +
      '<div class="chat-main" id="admChatMain"><div class="empty-state"><h3>Pick a conversation</h3><p>Student messages about lessons appear here. Your own chats as a learner stay on the student Chat page.</p></div></div></div>'), 'admin');
    function loadList() {
      var box = $('#admChatList');
      if (!box) return;
      apiFetch('/api/chat/threads').then(function (r) {
        var list = (r.threads || []).filter(function (t) { return t.mode === 'teacher'; });
        if (!list.length) { box.innerHTML = '<p class="muted small">No student messages yet.</p>'; return; }
        box.innerHTML = list.map(function (t) {
          var mine = t.teacherId === user.id ? t.unread : 0;
          var last = t.lastMessage;
          var preview = last ? (last.body || (last.hasAttachment ? 'Sent a file' : '')) : 'No messages yet';
          var assigned = user.role === 'admin' && t.teacherId !== user.id ? '<span class="tag alt">' + esc(t.teacherName || 'Teacher') + '</span>' : '';
          return '<button type="button" class="chat-list-row" data-adm-thread="' + esc(t.id) + '"><span class="grow"><strong>' + esc(t.studentName || 'Student') + '</strong> ' + assigned + '<br><span class="muted small">' + esc((t.topicName || t.subjectName || '') + (preview ? ' · ' + preview.slice(0, 70) : '')) + '</span></span>' +
            (mine > 0 ? '<span class="tag warn">' + mine + ' new</span>' : '') + '</button>';
        }).join('');
      }).catch(function () { box.innerHTML = '<p class="muted small">Could not load conversations.</p>'; });
    }
    var listBox = $('#admChatList');
    if (listBox) listBox.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-adm-thread]') : null;
      if (!b) return;
      apiFetch('/api/chat/threads/' + encodeURIComponent(b.getAttribute('data-adm-thread'))).then(function (r) {
        var main = $('#admChatMain');
        if (!main) return;
        main.innerHTML = '<div id="admChatMount"></div>';
        mountChatPane($('#admChatMount', main), r.thread, {
          side: 'teacher',
          title: r.thread.studentName || 'Student',
          subtitle: chatThreadSub(r.thread),
          canReply: r.thread.teacherId === user.id || user.role === 'admin',
          onChanged: function () { loadList(); }
        });
        if (window.innerWidth < 900) main.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
      }).catch(function () {});
    });
    loadList();
  }

  /* ---------- Admin lessons: publish/unpublish + edit + AI ---------- */
  function viewAdminLessons() {
    if (!guardStaff()) return;
    var LES = [];
    var lesEx = [];
    var lesGenItems = [];
    var lesRefineSug = null;
    var curLes = null;
    var head = adminHead('Lessons', 'Edit lesson notes and exercises, publish or unpublish lessons for students, refine a lesson with AI, or let AI set draft questions from it.');
    var subjectOpts = '<option value="all">All subjects</option>' + Object.keys(DATA.subjects).map(function (sid) {
      return '<option value="' + esc(sid) + '">' + esc(DATA.subjects[sid].name) + '</option>';
    }).join('');
    render(adminShell('lessons', head +
      '<div id="lesMsg"></div>' +
      '<div class="admin-filters"><div class="field"><label class="flabel" for="lesSubject">Subject</label><select class="text-input" id="lesSubject">' + subjectOpts + '</select></div>' +
      '<div class="field"><label class="flabel" for="lesSearch">Search lessons</label><input class="text-input" id="lesSearch" type="search" placeholder="Search lesson names…"></div></div>' +
      '<div id="lesList" class="list"><div class="load-note" role="status"><span><span class="spinner-note" aria-hidden="true"></span>Loading lessons…</span></div></div>' +
      '<dialog class="confirm les-dlg" id="lesDlg" aria-labelledby="lesDlgTitle"><h2 id="lesDlgTitle">Edit lesson</h2><div id="lesDlgBody"></div></dialog>'), 'admin');
    function pageMsg(kind, text) {
      var m = $('#lesMsg');
      if (m) m.innerHTML = notice(kind, text);
    }
    function patchLesson(l, body) {
      return apiFetch('/api/admin/lessons/' + encodeURIComponent(l.subjectId) + '/' + encodeURIComponent(l.topicId), { method: 'PATCH', body: body });
    }
    function renderRows() {
      var box = $('#lesList');
      if (!box) return;
      var sid = $('#lesSubject').value;
      var q = ($('#lesSearch').value || '').trim().toLowerCase();
      var list = LES.filter(function (l) {
        return (sid === 'all' || l.subjectId === sid) && (!q || l.name.toLowerCase().indexOf(q) > -1 || l.topicId.indexOf(q) > -1);
      });
      if (!list.length) {
        box.innerHTML = '<div class="empty-state"><h3>No lessons match</h3><p>Try a different subject or search.</p></div>';
        return;
      }
      box.innerHTML = list.map(function (l) {
        var st = l.status || 'published';
        return '<div class="q-row" data-les-subject="' + esc(l.subjectId) + '" data-les-topic="' + esc(l.topicId) + '">' +
          '<div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start"><p class="q-stem" style="margin:0;flex:1">' + esc(l.name) + '</p>' + statusTag(st) + '</div>' +
          '<p class="small muted" style="margin:6px 0 0">' + esc(l.subjectName) + (l.minutes ? ' · ~' + l.minutes + ' min' : '') + ' · ' + l.lessonWords + ' words · ' + (l.exercises || []).length + ' exercises · ' +
          l.counts.published + ' published Qs' + (l.counts.draft ? ' · ' + l.counts.draft + ' drafts' : '') + (l.counts.flagged ? ' · ' + l.counts.flagged + ' flagged' : '') + '</p>' +
          '<div class="actions" style="margin-top:10px"><button type="button" class="btn btn-ghost btn-sm" data-les-edit>Edit lesson</button>' +
          (st === 'published'
            ? '<button type="button" class="btn btn-danger-ghost btn-sm" data-les-unpub>Unpublish</button>'
            : '<button type="button" class="btn btn-primary btn-sm" data-les-pub>Publish</button>') +
          '</div></div>';
      }).join('');
    }
    function loadLessons() {
      return apiFetch('/api/admin/lessons').then(function (r) {
        LES = r.lessons || [];
        renderRows();
      }).catch(function (err) {
        var box = $('#lesList');
        if (box) box.innerHTML = notice('err', 'Could not load lessons: ' + esc(err.message || 'error'));
      });
    }
    function dlgMsg(kind, text) {
      var m = $('#lesDlgMsg');
      if (m) m.innerHTML = notice(kind, text);
    }
    function renderExRows() {
      var box = $('#lesExList');
      if (!box) return;
      box.innerHTML = lesEx.length ? lesEx.map(function (ex, i) {
        return '<div class="les-ex-row"><input class="text-input" data-ex-i="' + i + '" data-ex-f="prompt" value="' + esc(ex.prompt) + '" placeholder="Exercise prompt" aria-label="Exercise ' + (i + 1) + ' prompt">' +
          '<input class="text-input" data-ex-i="' + i + '" data-ex-f="answer" value="' + esc(ex.answer) + '" placeholder="Answer" aria-label="Exercise ' + (i + 1) + ' answer">' +
          '<button type="button" class="btn btn-quiet btn-sm" data-ex-del="' + i + '" aria-label="Remove exercise ' + (i + 1) + '">' + ICON.x + '</button></div>';
      }).join('') : '<p class="muted small">No exercises yet — add one below.</p>';
    }
    function cleanExercises() {
      return lesEx.map(function (ex) { return { prompt: (ex.prompt || '').trim(), answer: (ex.answer || '').trim() }; })
        .filter(function (ex) { return ex.prompt && ex.answer; });
    }
    function openEditor(l) {
      curLes = l;
      lesEx = (l.exercises || []).map(function (ex) { return { prompt: ex.prompt, answer: ex.answer }; });
      lesGenItems = [];
      lesRefineSug = null;
      var titleEl = $('#lesDlgTitle');
      if (titleEl) titleEl.textContent = 'Edit lesson — ' + l.name;
      var body = $('#lesDlgBody');
      if (!body) return;
      var st = l.status || 'published';
      body.innerHTML = '<p class="muted small" style="margin-top:0">' + esc(l.subjectName) + ' · ID ' + esc(l.topicId) + ' · ' + l.counts.published + ' published questions · ' + l.counts.draft + ' drafts</p>' +
        '<div id="lesDlgMsg"></div>' +
        '<div class="field"><label class="flabel" for="lesName">Lesson name</label><input class="text-input" id="lesName" value="' + esc(l.name) + '"></div>' +
        '<div class="qform-grid">' +
        '<div class="field"><label class="flabel" for="lesMinutes">Minutes</label><input class="text-input" id="lesMinutes" type="number" min="1" max="600" value="' + (l.minutes || 20) + '"></div>' +
        '<div class="field"><label class="flabel" for="lesStatus">Visibility</label><select class="text-input" id="lesStatus">' +
        '<option value="published"' + (st === 'published' ? ' selected' : '') + '>Published (visible to students)</option>' +
        '<option value="draft"' + (st === 'draft' ? ' selected' : '') + '>Draft (unpublished)</option></select></div>' +
        '</div>' +
        '<div class="field"><label class="flabel" for="lesBody">Lesson text</label><textarea class="text-input" id="lesBody" rows="9" placeholder="Write the lesson explanation students read before practising…">' + esc(l.lesson || '') + '</textarea></div>' +
        '<div class="field"><label class="flabel" for="lesExList">Exercises (prompt + answer)</label><div id="lesExList"></div>' +
        '<button type="button" class="btn btn-ghost btn-sm" id="lesExAdd">Add exercise</button></div>' +
        '<div class="field"><label class="flabel" for="lesVQ">Video search query (for the online-videos link)</label><input class="text-input" id="lesVQ" value="' + esc(l.videoQuery || '') + '" placeholder="e.g. WAEC physics motion explained"></div>' +
        '<div class="ai-refine-panel" id="lesAiPanel"><div class="ai-refine-head"><div><h3>AI lesson editing</h3>' +
        '<p class="muted small" style="margin:4px 0 0">Like question refine: AI checks the lesson for errors, clarity and exercise answers, then suggests a rewrite. Nothing changes until you apply it and save.</p></div>' +
        '<button type="button" class="btn btn-ghost btn-sm" id="lesAiBtn">' + ICON.spark + ' Refine lesson with AI</button></div>' +
        '<div id="lesAiOut" aria-live="polite"></div></div>' +
        '<div class="ai-refine-panel"><h3 style="margin:0 0 4px;font-family:var(--font-head);color:var(--ink-green);font-size:1.05rem">Set questions with AI</h3>' +
        '<p class="muted small" style="margin:4px 0 10px">Generate draft practice questions from this lesson. They save only as drafts for your review.</p>' +
        '<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end">' +
        '<div class="field" style="margin:0"><label class="flabel" for="lesGenCount">How many</label><select class="text-input" id="lesGenCount"><option value="5" selected>5</option><option value="10">10</option></select></div>' +
        '<div class="field" style="margin:0"><label class="flabel" for="lesGenDiff">Difficulty</label><select class="text-input" id="lesGenDiff"><option>Medium</option><option>Easy</option><option>Hard</option><option>Mixed</option></select></div>' +
        '<button type="button" class="btn btn-ghost btn-sm" id="lesGenBtn">' + ICON.spark + ' Generate questions</button></div>' +
        '<div id="lesGenOut" aria-live="polite"></div></div>' +
        '<div class="actions" style="justify-content:flex-end;flex-wrap:wrap"><button type="button" class="btn btn-ghost btn-sm" data-les-close>Close</button>' +
        '<button type="button" class="btn btn-primary btn-sm" id="lesSave">Save lesson</button></div>';
      renderExRows();
      var dlg = $('#lesDlg');
      if (dlg && !dlg.open && dlg.showModal) dlg.showModal();
      $all('[data-les-close]', body).forEach(function (b) {
        b.addEventListener('click', function () { if (dlg) dlg.close(); });
      });
      var exAdd = $('#lesExAdd');
      if (exAdd) exAdd.addEventListener('click', function () { lesEx.push({ prompt: '', answer: '' }); renderExRows(); });
      var exList = $('#lesExList');
      if (exList) {
        exList.addEventListener('input', function (ev) {
          var inp = ev.target.closest ? ev.target.closest('[data-ex-i]') : null;
          if (inp) lesEx[parseInt(inp.getAttribute('data-ex-i'), 10)][inp.getAttribute('data-ex-f')] = inp.value;
        });
        exList.addEventListener('click', function (ev) {
          var del = ev.target.closest ? ev.target.closest('[data-ex-del]') : null;
          if (!del) return;
          lesEx.splice(parseInt(del.getAttribute('data-ex-del'), 10), 1);
          renderExRows();
        });
      }
      var saveBtn = $('#lesSave');
      if (saveBtn) saveBtn.addEventListener('click', function () {
        var name = $('#lesName').value.trim();
        var minutes = parseInt($('#lesMinutes').value, 10);
        var status = $('#lesStatus').value;
        var partial = lesEx.some(function (ex) { return !!((ex.prompt || '').trim() ^ (ex.answer || '').trim()); });
        if (name.length < 2) { dlgMsg('err', 'Give the lesson a name.'); return; }
        if (!Number.isInteger(minutes) || minutes < 1 || minutes > 600) { dlgMsg('err', 'Minutes must be between 1 and 600.'); return; }
        if (partial) { dlgMsg('err', 'One exercise is missing its prompt or answer — fill both or remove it.'); return; }
        saveBtn.disabled = true;
        saveBtn.innerHTML = 'Saving…';
        patchLesson(curLes, { name: name, minutes: minutes, status: status, lesson: $('#lesBody').value, exercises: cleanExercises(), videoQuery: $('#lesVQ').value.trim() })
          .then(function (r) {
            if (dlg) dlg.close();
            pageMsg('ok', 'Lesson saved — <strong>' + esc(r.lesson.name) + '</strong> is ' + (status === 'draft' ? 'unpublished (hidden from students)' : 'published') + '.');
            loadLessons();
          })
          .catch(function (err) {
            saveBtn.disabled = false;
            saveBtn.textContent = 'Save lesson';
            dlgMsg('err', 'Could not save: ' + esc(err.message || 'error'));
          });
      });
      var aiBtn = $('#lesAiBtn');
      if (aiBtn) aiBtn.addEventListener('click', function () {
        var out = $('#lesAiOut');
        var lessonText = $('#lesBody').value.trim();
        if (lessonText.length < 80) { if (out) out.innerHTML = notice('err', 'Write or paste the lesson text first (at least a short paragraph), then ask AI to refine it.'); return; }
        var oldHtml = aiBtn.innerHTML;
        aiBtn.disabled = true;
        aiBtn.innerHTML = '<span class="spinner" aria-hidden="true"></span> Refining…';
        if (out) out.innerHTML = '<p class="small muted" role="status">AI is checking the lesson, exercises and answers…</p>';
        apiFetch('/api/admin/ai/refine-lesson', {
          method: 'POST', timeout: 120000,
          body: { subjectId: curLes.subjectId, topicId: curLes.topicId, name: $('#lesName').value.trim(), minutes: parseInt($('#lesMinutes').value, 10) || null, lesson: lessonText, exercises: cleanExercises() }
        }).then(function (r) {
          aiBtn.disabled = false;
          aiBtn.innerHTML = oldHtml;
          renderLesRefine(r.suggestion || {});
        }).catch(function (err) {
          aiBtn.disabled = false;
          aiBtn.innerHTML = oldHtml;
          if (out) out.innerHTML = notice('err', 'AI lesson refine failed: ' + esc(err.message || 'error'));
        });
      });
      var genBtn = $('#lesGenBtn');
      if (genBtn) genBtn.addEventListener('click', function () {
        var out = $('#lesGenOut');
        var oldHtml = genBtn.innerHTML;
        genBtn.disabled = true;
        genBtn.innerHTML = '<span class="spinner" aria-hidden="true"></span> Setting questions…';
        if (out) out.innerHTML = '<p class="small muted" role="status">AI is setting questions from this lesson…</p>';
        apiFetch('/api/admin/ai/generate-questions', {
          method: 'POST', timeout: 120000,
          body: { subjectId: curLes.subjectId, topicId: curLes.topicId, count: parseInt($('#lesGenCount').value, 10), difficulty: $('#lesGenDiff').value }
        }).then(function (r) {
          genBtn.disabled = false;
          genBtn.innerHTML = oldHtml;
          renderGenPreview(r);
        }).catch(function (err) {
          genBtn.disabled = false;
          genBtn.innerHTML = oldHtml;
          if (out) out.innerHTML = notice('err', 'AI question-setting failed: ' + esc(err.message || 'error'));
        });
      });
    }
    function renderLesRefine(sug) {
      lesRefineSug = sug;
      var out = $('#lesAiOut');
      if (!out) return;
      var scoreChip = sug.qualityScore != null ? '<span class="tag ' + (sug.qualityScore >= 75 ? 'ok' : sug.qualityScore >= 45 ? 'warn' : 'flagged') + '">Quality of your lesson draft: ' + sug.qualityScore + '/100</span>' : '';
      var issuesHtml = (sug.issues && sug.issues.length)
        ? '<div class="notice warn" style="margin:10px 0"><span><strong>Worth fixing:</strong><ul class="ai-list">' + sug.issues.map(function (s2) { return '<li>' + esc(s2) + '</li>'; }).join('') + '</ul></span></div>'
        : '<p class="small muted" style="margin:10px 0">No issues flagged by AI.</p>';
      var imprHtml = (sug.improvements && sug.improvements.length)
        ? '<p class="small" style="margin:10px 0 4px"><strong>What the refined version changes:</strong></p><ul class="ai-list small muted">' + sug.improvements.map(function (s2) { return '<li>' + esc(s2) + '</li>'; }).join('') + '</ul>'
        : '';
      var exHtml = (sug.refinedExercises && sug.refinedExercises.length)
        ? '<p class="small" style="margin:12px 0 4px"><strong>Suggested exercises:</strong></p><ol class="ai-list small">' + sug.refinedExercises.map(function (ex) { return '<li>' + esc(ex.prompt) + ' <span class="muted">— ' + esc(ex.answer) + '</span></li>'; }).join('') + '</ol>'
        : '';
      out.innerHTML = '<div style="margin-top:12px"><p style="display:flex;gap:6px;flex-wrap:wrap;margin:0 0 6px">' + scoreChip + '<span class="chip">AI suggestion — review before applying</span></p>' +
        (sug.summary ? '<p class="small" style="margin:0 0 8px">' + esc(sug.summary) + '</p>' : '') +
        '<div class="card les-refine-preview"><p class="small muted" style="margin-top:0"><strong>Refined lesson text</strong></p><div class="les-refine-text small">' + chatTextHTML(sug.refinedLesson || '') + '</div></div>' +
        issuesHtml + imprHtml + exHtml +
        '<div class="actions" style="margin-top:12px;flex-wrap:wrap">' +
        '<button type="button" class="btn btn-primary btn-sm" id="lesAiApplyAll">Apply refined lesson &amp; exercises</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" id="lesAiApplyText">Apply lesson text only</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" id="lesAiApplyEx">Apply exercises only</button>' +
        '<button type="button" class="btn btn-quiet btn-sm" id="lesAiDismiss">Dismiss suggestions</button></div></div>';
      function applyText() { var ta = $('#lesBody'); if (ta && sug.refinedLesson) ta.value = sug.refinedLesson; }
      function applyEx() {
        if (sug.refinedExercises && sug.refinedExercises.length) {
          lesEx = sug.refinedExercises.map(function (ex) { return { prompt: ex.prompt, answer: ex.answer }; });
          renderExRows();
        }
      }
      var bAll = $('#lesAiApplyAll');
      if (bAll) bAll.addEventListener('click', function () {
        applyText(); applyEx();
        out.innerHTML = notice('ok', 'Refined lesson and exercises applied to the editor. Review them, then Save lesson.');
      });
      var bText = $('#lesAiApplyText');
      if (bText) bText.addEventListener('click', function () {
        applyText();
        out.innerHTML = notice('ok', 'Refined lesson text applied to the editor. Review it, then Save lesson.');
      });
      var bEx = $('#lesAiApplyEx');
      if (bEx) bEx.addEventListener('click', function () {
        applyEx();
        out.innerHTML = notice('ok', 'Refined exercises applied to the editor. Review them, then Save lesson.');
      });
      var bDis = $('#lesAiDismiss');
      if (bDis) bDis.addEventListener('click', function () { lesRefineSug = null; out.innerHTML = ''; });
    }
    function renderGenPreview(r) {
      var out = $('#lesGenOut');
      if (!out) return;
      lesGenItems = r.questions || [];
      if (!lesGenItems.length) {
        out.innerHTML = notice('warn', 'AI returned no usable questions this time — please try again.');
        return;
      }
      out.innerHTML = '<p class="small muted" style="margin:12px 0 4px">' + lesGenItems.length + ' question(s) generated' + (r.dropped ? ' (' + r.dropped + ' dropped as unusable)' : '') + '. Unticked ones will not be saved.</p>' +
        lesGenItems.map(function (qq, i) {
          var opts = qq.options.map(function (o, oi) {
            return '<span class="tag ' + (oi === qq.answer ? 'ok' : '') + '">' + 'ABCD'[oi] + '</span> ' + esc(o) + (oi === qq.answer ? ' <strong>(correct)</strong>' : '');
          }).join('<br>');
          return '<div class="q-row les-gen-item"><label style="display:flex;gap:8px;align-items:flex-start;cursor:pointer"><input type="checkbox" class="les-gen-check" value="' + i + '" checked style="margin-top:4px"><span><strong>' + esc(qq.q) + '</strong><br><span class="small">' + opts + '</span>' +
            '<br><span class="small muted">' + esc(qq.explanation) + '</span> <span class="tag alt">' + esc(qq.difficulty || '') + '</span></span></label></div>';
        }).join('') +
        '<div class="actions" style="margin-top:10px"><button type="button" class="btn btn-primary btn-sm" id="lesGenSave">Save selected as drafts</button></div>';
      var saveBtn = $('#lesGenSave');
      if (saveBtn) saveBtn.addEventListener('click', async function () {
        var picked = $all('.les-gen-check').filter(function (c) { return c.checked; }).map(function (c) { return lesGenItems[parseInt(c.value, 10)]; });
        if (!picked.length) { out.innerHTML = notice('warn', 'Tick at least one question to save.'); return; }
        saveBtn.disabled = true;
        var ok = 0, bad = 0;
        for (var i = 0; i < picked.length; i++) {
          saveBtn.textContent = 'Saving ' + (i + 1) + '/' + picked.length + '…';
          try {
            await apiFetch('/api/admin/questions', {
              method: 'POST',
              body: {
                subjectId: curLes.subjectId, topicId: curLes.topicId, q: picked[i].q, options: picked[i].options,
                answer: picked[i].answer, explanation: picked[i].explanation, difficulty: picked[i].difficulty || 'Medium',
                yearTag: 'AI draft', source: 'AI generated', status: 'draft'
              }
            });
            ok++;
          } catch (e) { bad++; }
        }
        saveBtn.disabled = false;
        saveBtn.textContent = 'Save selected as drafts';
        out.innerHTML = notice(bad ? 'warn' : 'ok', 'Saved ' + ok + ' question(s) as drafts' + (bad ? ' · ' + bad + ' failed' : '') + '. Review them in the Question bank before publishing.');
        loadLessons();
      });
    }
    var listBox = $('#lesList');
    if (listBox) listBox.addEventListener('click', function (ev) {
      var row = ev.target.closest ? ev.target.closest('[data-les-subject]') : null;
      if (!row) return;
      var l = LES.filter(function (x) { return x.subjectId === row.getAttribute('data-les-subject') && x.topicId === row.getAttribute('data-les-topic'); })[0];
      if (!l) return;
      var editBtn = ev.target.closest ? ev.target.closest('[data-les-edit]') : null;
      if (editBtn) { openEditor(l); return; }
      var pubBtn = ev.target.closest ? ev.target.closest('[data-les-pub]') : null;
      if (pubBtn) {
        pubBtn.disabled = true;
        patchLesson(l, { status: 'published' }).then(function () {
          pageMsg('ok', 'Lesson published — <strong>' + esc(l.name) + '</strong> is now visible to students.');
          loadLessons();
        }).catch(function (err) { pubBtn.disabled = false; pageMsg('err', 'Could not publish: ' + esc(err.message || 'error')); });
        return;
      }
      var unpubBtn = ev.target.closest ? ev.target.closest('[data-les-unpub]') : null;
      if (unpubBtn) {
        if (!unpubBtn.dataset.armed) {
          unpubBtn.dataset.armed = '1';
          unpubBtn.textContent = 'Click again to unpublish';
          unpubBtn.classList.add('armed');
          setTimeout(function () { if (unpubBtn.isConnected) { delete unpubBtn.dataset.armed; unpubBtn.textContent = 'Unpublish'; unpubBtn.classList.remove('armed'); } }, 3000);
          return;
        }
        unpubBtn.disabled = true;
        patchLesson(l, { status: 'draft' }).then(function () {
          pageMsg('warn', 'Lesson unpublished — <strong>' + esc(l.name) + '</strong> is hidden from students.');
          loadLessons();
        }).catch(function (err) { unpubBtn.disabled = false; pageMsg('err', 'Could not unpublish: ' + esc(err.message || 'error')); });
      }
    });
    var subjSel = $('#lesSubject'), searchEl = $('#lesSearch');
    if (subjSel) subjSel.addEventListener('change', renderRows);
    if (searchEl) searchEl.addEventListener('input', renderRows);
    loadLessons();
  }

  /* ---------- Virtual labs (games) ---------- */
  var LABS = [
    { slug: 'chemistry', name: 'Chemistry Lab', tag: 'Mix and react', desc: 'Reaction bench with fizzing gases and precipitates, plus a periodic-table explorer, organic builder, reaction-rates lab, pH lab and separation game.', points: '6 stations · 17 quests' },
    { slug: 'biology', name: 'Biology Lab', tag: 'Grow and balance', desc: 'Photosynthesis bench, ecosystem tank and DNA recipe — plus Punnett genetics, a breathing/circulation tracer, microbe growth curves and a transpiration potometer.', points: '7 stations · 16 quests' },
    { slug: 'physics', name: 'Physics Lab', tag: 'Build and measure', desc: 'Circuit builder and motion sandbox, plus waves, forces on an incline, fluid pressure and light/refraction benches with live meters and graphs.', points: '6 benches · 18 quests' },
    { slug: 'mathematics', name: 'Mathematics Lab', tag: 'Plot and prove', desc: 'Graph parabolas with live vertex and gradient readouts, rotate the unit circle, chase circle theorems, run probability trials and build sequences term by term.', points: '6 stations · 18 quests' }
  ];
  function viewLabs() {
    var html = '<h1>Virtual science labs</h1>' +
      '<p class="muted" style="margin-top:0;max-width:65ch">Mix, grow, wire and measure — safe experiments you can repeat as often as you like. Each lab sets quests with points, saves your progress on this device, and explains the science behind every result.</p>' +
      '<div class="grid">' + LABS.map(function (l) {
        return '<a class="card" href="#/lab/' + l.slug + '"><span class="tag">' + esc(l.tag) + '</span><h3 style="margin-top:10px">' + esc(l.name) + '</h3><p class="muted">' + esc(l.desc) + '</p><span class="small muted">' + esc(l.points) + '</span><br><span class="go">Open lab ' + ICON.chev + '</span></a>';
      }).join('') + '</div>' +
      '<div class="notice ok" style="margin-top:18px"><span><strong>Virtual only.</strong> These labs simulate experiments safely in your browser — never mix real chemicals or wire mains electricity without your teacher.</span></div>';
    render(html, 'labs');
  }
  function viewLab(slug) {
    var lab = LABS.filter(function (l) { return l.slug === slug; })[0];
    if (!lab) { location.hash = '#/labs'; return; }
    var html = '<p class="small" style="margin-top:0"><a href="#/labs">All labs</a> · <button type="button" class="btn btn-ghost btn-sm" data-lab-fullscreen data-lab-src="/assets/labs/' + esc(lab.slug) + '.html">Open full screen</button></p>' +
      '<h1 style="margin-top:0">' + esc(lab.name) + '</h1>' +
      '<div class="lab-shell"><div class="lab-loading" data-lab-loading><span><span class="spinner-note" aria-hidden="true"></span>Loading lab…</span></div>' +
      '<iframe class="lab-frame" src="assets/labs/' + esc(lab.slug) + '.html" title="' + esc(lab.name) + ' — interactive lab game" loading="lazy"></iframe></div>';
    render(html, 'labs');
    var labFrame = document.querySelector('iframe.lab-frame');
    if (labFrame) {
      var hideLabLoading = function () { var l = document.querySelector('[data-lab-loading]'); if (l) l.remove(); };
      labFrame.addEventListener('load', function () {
        try { if (!/assets\/labs\//.test((labFrame.contentDocument && labFrame.contentDocument.URL) || '')) return; } catch (e) {}
        hideLabLoading();
      });
      try { var lcd = labFrame.contentDocument; if (lcd && lcd.readyState === 'complete' && /assets\/labs\//.test(lcd.URL || '')) hideLabLoading(); } catch (e) {}
    }
    var fsBtn = document.querySelector('[data-lab-fullscreen]');
    if (fsBtn) fsBtn.addEventListener('click', function () {
      var url = fsBtn.getAttribute('data-lab-src');
      var w = null;
      try { w = window.open(url, '_blank', 'noopener'); } catch (e) {}
      if (!w) window.location.href = url;
    });
  }

  /* ---------- Classes & assignments (student) ---------- */
  function asgKindLabel(k) { return k === 'mock' ? 'Mock exam' : (k === 'practice' ? 'Practice' : 'Lesson'); }
  function asgDueText(a) {
    if (!a.dueAt) return 'No due date';
    try { return 'Due ' + new Date(a.dueAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); } catch (e) { return ''; }
  }
  function asgStartHref(a) {
    if (a.kind === 'mock') return '#/subjects/' + a.subjectId + '/mock?asg=' + encodeURIComponent(a.id);
    return '#/subjects/' + a.subjectId + '/topics/' + a.topicId + '?asg=' + encodeURIComponent(a.id);
  }
  function viewMyClasses() {
    if (!user) {
      render('<div class="empty-state"><h1>Sign in to see your classes</h1><p>Join a class with the code from your teacher to see assignments set for you.</p><p class="actions" style="justify-content:center"><a class="btn btn-primary" href="#/login">Log in</a><a class="btn btn-ghost" href="#/signup">Create account</a></p></div>', 'classes');
      return;
    }
    if (!apiMode || !apiToken()) {
      render('<h1>My classes</h1>' + notice('err', 'Classes need the SciencePrep server, which is not connected right now.') + '<p><a class="btn btn-primary" href="#/">Back home</a></p>', 'classes');
      return;
    }
    var html = '<h1>My classes</h1>' +
      '<p class="muted" style="margin-top:0;max-width:65ch">Join a class with the code your teacher gives you. Assignments appear here with due dates — finishing a lesson, practice set or mock records your result for your teacher automatically.</p>' +
      '<div class="card" style="max-width:520px"><h3 style="margin-top:0">Join a class</h3><div id="joinMsg"></div>' +
      '<form id="joinForm" style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end"><div class="field" style="margin:0;flex:1;min-width:180px"><label class="flabel" for="joinCode">Class code</label><input class="text-input cls-code" id="joinCode" placeholder="e.g. K7P2QX" maxlength="12" style="text-transform:uppercase"></div>' +
      '<button type="submit" class="btn btn-primary" id="joinBtn">Join class</button></form></div>' +
      '<div class="section-head"><h2>Your classes</h2></div><div id="myClsList" class="list"><div class="load-note" role="status"><span><span class="spinner-note" aria-hidden="true"></span>Loading your classes…</span></div></div>' +
      '<div class="section-head" style="margin-top:22px"><h2>Assignments for you</h2></div><div id="myAsgList" class="list"><div class="load-note" role="status"><span><span class="spinner-note" aria-hidden="true"></span>Loading assignments…</span></div></div>';
    render(html, 'classes');
    function loadAll() {
      return Promise.all([
        apiFetch('/api/me/classes').catch(function () { return { classes: [] }; }),
        apiFetch('/api/me/assignments').catch(function () { return { assignments: [] }; })
      ]).then(function (rs) {
        var clses = rs[0].classes || [];
        var asgs = rs[1].assignments || [];
        var cb = $('#myClsList'), ab = $('#myAsgList');
        if (cb) cb.innerHTML = clses.length ? clses.map(function (c) {
          return '<div class="q-row"><p class="q-stem" style="margin:0">' + esc(c.name) + ' <span class="tag alt cls-code">' + esc(c.code) + '</span></p>' +
            '<p class="small muted" style="margin:6px 0 0">With ' + esc(c.teacherName || 'your teacher') + (c.subjectName ? ' · ' + esc(c.subjectName) : '') + ' · ' + c.studentCount + ' students</p></div>';
        }).join('') : '<div class="empty-state"><h3>No classes yet</h3><p>Ask your teacher for a class code and join above.</p></div>';
        if (ab) ab.innerHTML = asgs.length ? asgs.map(function (a) {
          var tag = a.done ? '<span class="tag ok">Done</span>' : (a.overdue ? '<span class="tag flagged">Overdue</span>' : '<span class="tag alt">To do</span>');
          var meta = esc(a.className) + ' · ' + esc(a.subjectName) + (a.topicName ? ' — ' + esc(a.topicName) : '') + ' · ' + asgKindLabel(a.kind) + ' · ' + esc(asgDueText(a));
          var prog = '<p class="small muted" style="margin:6px 0 0">' + a.progressPct + '% through' + (a.acc != null ? ' · ' + a.acc + '% accuracy' : '') +
            (a.score ? ' · scored ' + a.score.correct + '/' + a.score.total : '') + '</p>' + progressBar(a.progressPct || 0, false, 'Assignment progress');
          return '<div class="q-row"><div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start"><p class="q-stem" style="margin:0;flex:1">' + esc(a.title) + '</p>' + tag + '</div>' +
            '<p class="small muted" style="margin:6px 0 0">' + meta + '</p>' +
            (a.instructions ? '<p class="small" style="margin:6px 0 0">' + esc(a.instructions) + '</p>' : '') +
            prog +
            '<div class="actions" style="margin-top:10px"><a class="btn btn-primary btn-sm" href="' + esc(asgStartHref(a)) + '">' + (a.done ? 'Revisit' : 'Start') + '</a></div></div>';
        }).join('') : '<div class="empty-state"><h3>No assignments yet</h3><p>When your teacher sets work for your class, it will appear here.</p></div>';
      });
    }
    var jf = $('#joinForm');
    if (jf) jf.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var code = ($('#joinCode').value || '').trim().toUpperCase();
      var msg = $('#joinMsg');
      var btn = $('#joinBtn');
      if (code.length < 4) { if (msg) msg.innerHTML = notice('err', 'Enter the full class code from your teacher.'); return; }
      if (btn) { btn.disabled = true; btn.textContent = 'Joining…'; }
      apiFetch('/api/me/classes/join', { method: 'POST', body: { code: code } }).then(function (r) {
        if (btn) { btn.disabled = false; btn.textContent = 'Join class'; }
        if (msg) msg.innerHTML = notice('ok', r.already ? 'You are already in <strong>' + esc(r.class.name) + '</strong>.' : 'Welcome to <strong>' + esc(r.class.name) + '</strong> — assignments from this class will appear below.');
        var ci = $('#joinCode'); if (ci) ci.value = '';
        loadAll();
      }).catch(function (err) {
        if (btn) { btn.disabled = false; btn.textContent = 'Join class'; }
        if (msg) msg.innerHTML = notice('err', esc(err.message || 'Could not join that class.'));
      });
    });
    loadAll();
  }

  /* ---------- Classes & assignments (teacher/admin) ---------- */
  function viewAdminClasses() {
    if (!guardStaff()) return;
    var CLS = [], ASG = [], expandedCls = null;
    var head = adminHead('Classes', 'Create a class, share its join code, add students, and set assignments. Students record completion automatically from their practice, lesson tests and mocks.');
    render(adminShell('classes', head +
      '<div id="clsMsg"></div>' +
      '<details class="q-row" style="margin-bottom:18px"><summary style="cursor:pointer;font-weight:700;color:var(--green);font-family:var(--font-head)">Create a new class</summary>' +
      '<form id="clsCreateForm" style="margin-top:14px"><div class="qform-grid">' +
      '<div class="field"><label class="flabel" for="clsNewName">Class name</label><input class="text-input" id="clsNewName" placeholder="e.g. SS2 Science A" required></div>' +
      '<div class="field"><label class="flabel" for="clsNewSubject">Focus subject (optional)</label><select class="text-input" id="clsNewSubject"><option value="">No focus subject</option>' +
      Object.keys(DATA.subjects).map(function (sid) { return '<option value="' + esc(sid) + '">' + esc(DATA.subjects[sid].name) + '</option>'; }).join('') + '</select></div>' +
      '</div><button type="submit" class="btn btn-primary btn-sm" id="clsCreateBtn">Create class</button></form></details>' +
      '<div id="clsList" class="list"><div class="load-note" role="status"><span><span class="spinner-note" aria-hidden="true"></span>Loading classes…</span></div></div>' +
      '<dialog class="confirm les-dlg" id="asgReportDlg" aria-labelledby="asgReportTitle"><h2 id="asgReportTitle">Assignment report</h2><div id="asgReportBody"></div></dialog>'), 'admin');
    function pageMsg(kind, text) {
      var m = $('#clsMsg');
      if (m) m.innerHTML = notice(kind, text);
    }
    function subjectOptions() {
      return Object.keys(DATA.subjects).map(function (sid) { return '<option value="' + esc(sid) + '">' + esc(DATA.subjects[sid].name) + '</option>'; }).join('');
    }
    function asgRowsFor(clsId) {
      var list = ASG.filter(function (a) { return a.classId === clsId; });
      if (!list.length) return '<p class="small muted">No assignments yet for this class.</p>';
      return list.map(function (a) {
        return '<div class="q-row" style="margin:8px 0"><div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start"><p class="q-stem" style="margin:0;flex:1">' + esc(a.title) + '</p>' +
          '<span class="tag alt">' + a.doneCount + '/' + a.enrolled + ' done</span></div>' +
          '<p class="small muted" style="margin:6px 0 0">' + asgKindLabel(a.kind) + ' · ' + esc(a.subjectName) + (a.topicName ? ' — ' + esc(a.topicName) : '') + ' · ' + esc(asgDueText(a)) + (a.minutes ? ' · ' + a.minutes + ' min' : '') + '</p>' +
          '<div class="actions" style="margin-top:8px"><button type="button" class="btn btn-ghost btn-sm" data-asg-report="' + esc(a.id) + '">View report</button>' +
          '<button type="button" class="btn btn-danger-ghost btn-sm" data-asg-del="' + esc(a.id) + '">Delete</button></div></div>';
      }).join('');
    }
    function studentRowsFor(c) {
      var ids = c.studentIds || [];
      if (!ids.length) return '<p class="small muted">No students yet — share the class code or add by email above.</p>';
      return ids.map(function (id) {
        var u = (c._students || []).filter(function (x) { return x.id === id; })[0];
        if (!u) return '';
        return '<div style="display:flex;justify-content:space-between;gap:10px;align-items:center;padding:6px 0;border-bottom:1px dashed var(--line)"><span><strong>' + esc(u.name) + '</strong> <span class="small muted">' + esc(u.email) + '</span></span>' +
          '<button type="button" class="btn btn-quiet btn-sm" data-cls-rmstu="' + esc(id) + '" aria-label="Remove ' + esc(u.name) + '">Remove</button></div>';
      }).join('');
    }
    function renderClasses() {
      var box = $('#clsList');
      if (!box) return;
      if (!CLS.length) {
        box.innerHTML = '<div class="empty-state"><h3>No classes yet</h3><p>Create your first class above, then share its code with students.</p></div>';
        return;
      }
      box.innerHTML = CLS.map(function (c) {
        var open = expandedCls === c.id;
        return '<div class="q-row" data-cls-card="' + esc(c.id) + '">' +
          '<div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start"><p class="q-stem" style="margin:0;flex:1">' + esc(c.name) + '</p><span class="tag alt cls-code">' + esc(c.code) + '</span></div>' +
          '<p class="small muted" style="margin:6px 0 0">' + (c.subjectName ? esc(c.subjectName) + ' · ' : '') + c.studentCount + ' students · ' + c.assignmentCount + ' assignments' + (user.role === 'admin' && c.teacherId !== user.id ? ' · by ' + esc(c.teacherName) : '') + '</p>' +
          '<div class="actions" style="margin-top:10px"><button type="button" class="btn btn-ghost btn-sm" data-cls-manage="' + esc(c.id) + '">' + (open ? 'Close manage' : 'Manage class') + '</button>' +
          '<button type="button" class="btn btn-danger-ghost btn-sm" data-cls-del="' + esc(c.id) + '">Delete class</button></div>' +
          (open
            ? '<div class="cls-panel">' +
              '<h3 style="margin:0 0 8px">Students</h3>' + studentRowsFor(c) +
              '<form data-cls-addform="' + esc(c.id) + '" style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;margin:10px 0 4px"><div class="field" style="margin:0;flex:1;min-width:180px"><label class="flabel">Add student by email</label><input class="text-input" type="email" data-cls-email placeholder="student@example.com" required></div><button type="submit" class="btn btn-ghost btn-sm">Add student</button></form>' +
              '<p class="small muted">Or share the join code <strong class="cls-code">' + esc(c.code) + '</strong> — students enter it on their Classes page.</p>' +
              '<h3 style="margin:16px 0 8px">Assignments</h3>' + asgRowsFor(c.id) +
              '<form data-asg-form="' + esc(c.id) + '" style="margin-top:14px;border-top:1px dashed var(--line);padding-top:12px">' +
              '<p style="margin:0 0 8px"><strong>Set a new assignment</strong></p>' +
              '<div class="field"><label class="flabel">Title</label><input class="text-input" data-asg-title placeholder="e.g. Finish Motion and forces practice" required></div>' +
              '<div class="qform-grid">' +
              '<div class="field"><label class="flabel">Type</label><select class="text-input" data-asg-kind><option value="lesson">Lesson (finish the lesson)</option><option value="practice">Practice set</option><option value="mock">Subject mock</option></select></div>' +
              '<div class="field"><label class="flabel">Subject</label><select class="text-input" data-asg-subject>' + subjectOptions() + '</select></div>' +
              '<div class="field"><label class="flabel">Lesson (not needed for mock)</label><select class="text-input" data-asg-topic></select></div>' +
              '<div class="field"><label class="flabel">Mock minutes</label><input class="text-input" type="number" min="1" max="180" value="20" data-asg-minutes></div>' +
              '<div class="field"><label class="flabel">Due date (optional)</label><input class="text-input" type="date" data-asg-due></div>' +
              '</div>' +
              '<div class="field"><label class="flabel">Instructions (optional)</label><textarea class="text-input" rows="2" data-asg-notes placeholder="Anything students should know…"></textarea></div>' +
              '<button type="submit" class="btn btn-primary btn-sm">Create assignment</button></form>' +
              '<form data-ann-form="' + esc(c.id) + '" style="margin-top:14px;border-top:1px dashed var(--line);padding-top:12px">' +
              '<p style="margin:0 0 8px"><strong>Send an announcement</strong></p>' +
              '<div class="field"><label class="flabel">Title</label><input class="text-input" data-ann-title placeholder="e.g. Lab moved to Friday" maxlength="120" required></div>' +
              '<div class="field"><label class="flabel">Message</label><textarea class="text-input" rows="2" data-ann-body maxlength="500" placeholder="Message for all students in this class…" required></textarea></div>' +
              '<button type="submit" class="btn btn-primary btn-sm">Send announcement</button></form>' +
              '</div>'
            : '') +
          '</div>';
      }).join('');
      // fill topic selects in any open panel
      var firstSubj = Object.keys(DATA.subjects)[0];
      $all('[data-asg-subject]').forEach(function (sel) {
        var tsel = sel.closest('form').querySelector('[data-asg-topic]');
        fillTopicSelect(tsel, sel.value || firstSubj, '');
      });
    }
    function loadAll() {
      return Promise.all([
        apiFetch('/api/admin/classes').catch(function () { return { classes: [] }; }),
        apiFetch('/api/admin/assignments').catch(function () { return { assignments: [] }; }),
        apiFetch('/api/admin/users').catch(function () { return { users: [] }; })
      ]).then(function (rs) {
        CLS = rs[0].classes || [];
        ASG = rs[1].assignments || [];
        var users = rs[2].users || [];
        CLS.forEach(function (c) { c._students = (c.studentIds || []).map(function (id) { return users.filter(function (u) { return u.id === id; })[0]; }).filter(Boolean); });
        renderClasses();
      });
    }
    var createForm = $('#clsCreateForm');
    if (createForm) createForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var name = $('#clsNewName').value.trim();
      var btn = $('#clsCreateBtn');
      if (name.length < 2) { pageMsg('err', 'Give the class a name.'); return; }
      if (btn) { btn.disabled = true; btn.textContent = 'Creating…'; }
      apiFetch('/api/admin/classes', { method: 'POST', body: { name: name, subjectId: $('#clsNewSubject').value } }).then(function (r) {
        if (btn) { btn.disabled = false; btn.textContent = 'Create class'; }
        expandedCls = r.class.id;
        pageMsg('ok', 'Class created — share join code <strong class="cls-code">' + esc(r.class.code) + '</strong> with your students.');
        $('#clsNewName').value = '';
        loadAll();
      }).catch(function (err) {
        if (btn) { btn.disabled = false; btn.textContent = 'Create class'; }
        pageMsg('err', 'Could not create class: ' + esc(err.message || 'error'));
      });
    });
    function openReport(asgId) {
      var body = $('#asgReportBody');
      var titleEl = $('#asgReportTitle');
      if (!body) return;
      body.innerHTML = '<div class="load-note" role="status"><span><span class="spinner-note" aria-hidden="true"></span>Loading report…</span></div>';
      var dlg = $('#asgReportDlg');
      if (dlg && !dlg.open && dlg.showModal) dlg.showModal();
      apiFetch('/api/admin/assignments/' + encodeURIComponent(asgId) + '/report').then(function (r) {
        var a = r.assignment;
        if (titleEl) titleEl.textContent = a.title;
        var rows = (r.students || []).map(function (s) {
          var tag = s.done ? '<span class="tag ok">Done</span>' : (s.overdue ? '<span class="tag flagged">Overdue</span>' : '<span class="tag alt">To do</span>');
          return '<div style="display:flex;justify-content:space-between;gap:10px;align-items:center;padding:8px 0;border-bottom:1px dashed var(--line)"><span><strong>' + esc(s.name) + '</strong> <span class="small muted">' + esc(s.email) + '</span><br><span class="small muted">' + s.progressPct + '% through' + (s.acc != null ? ' · ' + s.acc + '% accuracy' : '') + (s.score ? ' · scored ' + s.score.correct + '/' + s.score.total : '') + ' · ' + chatAgo(s.lastActiveAt) + '</span></span>' + tag + '</div>';
        }).join('');
        body.innerHTML = '<p class="small muted" style="margin-top:0">' + esc(a.className) + ' · ' + asgKindLabel(a.kind) + ' · ' + a.doneCount + '/' + a.enrolled + ' done · ' + esc(asgDueText(a)) + '</p>' +
          (rows || '<p class="muted small">No students in this class yet.</p>') +
          '<div class="actions" style="justify-content:flex-end;margin-top:12px"><button type="button" class="btn btn-ghost btn-sm" data-rpt-close>Close</button></div>';
        var cb = $('[data-rpt-close]', body);
        if (cb) cb.addEventListener('click', function () { if (dlg) dlg.close(); });
      }).catch(function (err) {
        body.innerHTML = notice('err', 'Could not load report: ' + esc(err.message || 'error'));
      });
    }
    var listBox = $('#clsList');
    if (listBox) {
      listBox.addEventListener('change', function (ev) {
        var sel = ev.target.closest ? ev.target.closest('[data-asg-subject]') : null;
        if (!sel) return;
        var tsel = sel.closest('form').querySelector('[data-asg-topic]');
        fillTopicSelect(tsel, sel.value, '');
      });
      listBox.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var form = ev.target;
        var addForm = form.closest ? form.closest('[data-cls-addform]') : null;
        if (addForm) {
          var clsId = addForm.getAttribute('data-cls-addform');
          var email = form.querySelector('[data-cls-email]').value.trim();
          apiFetch('/api/admin/classes/' + encodeURIComponent(clsId) + '/students', { method: 'POST', body: { email: email } }).then(function () {
            pageMsg('ok', 'Student added to the class.');
            loadAll();
          }).catch(function (err) { pageMsg('err', esc(err.message || 'Could not add student.')); });
          return;
        }
        var asgForm = form.closest ? form.closest('[data-asg-form]') : null;
        if (asgForm) {
          var cid = asgForm.getAttribute('data-asg-form');
          var kind = form.querySelector('[data-asg-kind]').value;
          var topicId = form.querySelector('[data-asg-topic]').value;
          var payload = {
            classId: cid,
            title: form.querySelector('[data-asg-title]').value.trim(),
            kind: kind,
            subjectId: form.querySelector('[data-asg-subject]').value,
            topicId: topicId === 'all' ? '' : topicId,
            minutes: parseInt(form.querySelector('[data-asg-minutes]').value, 10),
            dueAt: form.querySelector('[data-asg-due]').value || null,
            instructions: form.querySelector('[data-asg-notes]').value.trim()
          };
          apiFetch('/api/admin/assignments', { method: 'POST', body: payload }).then(function () {
            pageMsg('ok', 'Assignment set — it now appears on your students’ Classes page.');
            loadAll();
          }).catch(function (err) { pageMsg('err', 'Could not set assignment: ' + esc(err.message || 'error')); });
          return;
        }
        var annForm = form.closest ? form.closest('[data-ann-form]') : null;
        if (annForm) {
          var annClsId = annForm.getAttribute('data-ann-form');
          var annTitle = form.querySelector('[data-ann-title]').value.trim();
          var annBody = form.querySelector('[data-ann-body]').value.trim();
          if (annTitle.length < 3 || annTitle.length > 120) { pageMsg('err', esc('Announcement title must be 3-120 characters.')); return; }
          if (!annBody || annBody.length > 500) { pageMsg('err', esc('Announcement message must be 1-500 characters.')); return; }
          var annBtn = form.querySelector('[type="submit"]');
          if (annBtn) { annBtn.disabled = true; annBtn.textContent = 'Sending…'; }
          apiFetch('/api/admin/classes/' + encodeURIComponent(annClsId) + '/announce', { method: 'POST', body: { title: annTitle, body: annBody } }).then(function (r) {
            if (annBtn) { annBtn.disabled = false; annBtn.textContent = 'Send announcement'; }
            form.querySelector('[data-ann-title]').value = '';
            form.querySelector('[data-ann-body]').value = '';
            pageMsg('ok', 'Announcement sent to ' + r.recipients + ' student(s) — it is in their notifications.');
          }).catch(function (err) {
            if (annBtn) { annBtn.disabled = false; annBtn.textContent = 'Send announcement'; }
            pageMsg('err', 'Could not send announcement: ' + esc(err.message || 'error'));
          });
        }
      });
      listBox.addEventListener('click', function (ev) {
        var t = ev.target;
        var manage = t.closest ? t.closest('[data-cls-manage]') : null;
        if (manage) {
          var id = manage.getAttribute('data-cls-manage');
          expandedCls = expandedCls === id ? null : id;
          renderClasses();
          return;
        }
        var rm = t.closest ? t.closest('[data-cls-rmstu]') : null;
        if (rm) {
          var card = rm.closest('[data-cls-card]');
          var cid2 = card.getAttribute('data-cls-card');
          apiFetch('/api/admin/classes/' + encodeURIComponent(cid2) + '/students/' + encodeURIComponent(rm.getAttribute('data-cls-rmstu')), { method: 'DELETE' }).then(function () {
            pageMsg('ok', 'Student removed from the class.');
            loadAll();
          }).catch(function (err) { pageMsg('err', esc(err.message || 'Could not remove student.')); });
          return;
        }
        var rep = t.closest ? t.closest('[data-asg-report]') : null;
        if (rep) { openReport(rep.getAttribute('data-asg-report')); return; }
        var delA = t.closest ? t.closest('[data-asg-del]') : null;
        if (delA) {
          if (!delA.dataset.armed) {
            delA.dataset.armed = '1'; delA.textContent = 'Click again to delete'; delA.classList.add('armed');
            setTimeout(function () { if (delA.isConnected) { delete delA.dataset.armed; delA.textContent = 'Delete'; delA.classList.remove('armed'); } }, 3000);
            return;
          }
          apiFetch('/api/admin/assignments/' + encodeURIComponent(delA.getAttribute('data-asg-del')), { method: 'DELETE' }).then(function () {
            pageMsg('ok', 'Assignment deleted.');
            loadAll();
          }).catch(function (err) { pageMsg('err', esc(err.message || 'Could not delete assignment.')); });
          return;
        }
        var delC = t.closest ? t.closest('[data-cls-del]') : null;
        if (delC) {
          if (!delC.dataset.armed) {
            delC.dataset.armed = '1'; delC.textContent = 'Click again to delete class'; delC.classList.add('armed');
            setTimeout(function () { if (delC.isConnected) { delete delC.dataset.armed; delC.textContent = 'Delete class'; delC.classList.remove('armed'); } }, 3000);
            return;
          }
          var cid3 = delC.getAttribute('data-cls-del');
          if (expandedCls === cid3) expandedCls = null;
          apiFetch('/api/admin/classes/' + encodeURIComponent(cid3), { method: 'DELETE' }).then(function () {
            pageMsg('ok', 'Class deleted (its assignments were deleted too).');
            loadAll();
          }).catch(function (err) { pageMsg('err', esc(err.message || 'Could not delete class.')); });
        }
      });
    }
    loadAll();
  }

  /* ---------- Past-paper review queue (card by card) ---------- */
  function viewAdminReview() {
    if (!guardStaff()) return;
    var all = [], queue = [], idx = 0, publishedSession = 0, flaggedSession = 0, busy = false;
    var head = adminHead('Review papers', 'Work through draft past-paper questions one card at a time. Approve to publish, flag for a teacher, or skip for now.');
    var subjectOpts = '<option value="all">All subjects</option>' + Object.keys(DATA.subjects).map(function (sid) {
      return '<option value="' + esc(sid) + '">' + esc(DATA.subjects[sid].name) + '</option>';
    }).join('');
    render(adminShell('review', head +
      '<div id="rqMsg" aria-live="polite"></div>' +
      '<div class="admin-filters rq-filters">' +
      '<div class="field"><label class="flabel" for="rqSubject">Subject</label><select class="text-input" id="rqSubject">' + subjectOpts + '</select></div>' +
      '<div class="field"><label class="flabel" for="rqExam">Exam</label><select class="text-input" id="rqExam"><option value="all">All exams</option></select></div>' +
      '<div class="field"><label class="rq-include" for="rqIncludeAi"><input type="checkbox" id="rqIncludeAi"> Include AI-generated drafts too</label></div>' +
      '</div>' +
      '<p class="muted small rq-progress" id="rqProgress" role="status">Loading review queue…</p>' +
      '<div id="rqBody"><div class="load-note" role="status"><span><span class="spinner-note" aria-hidden="true"></span>Loading review queue…</span></div></div>'), 'admin');
    function setMsg(kind, html) { var m = $('#rqMsg'); if (m) m.innerHTML = html ? notice(kind, html) : ''; }
    function isPastPaper(q) { return /WAEC|NECO|JAMB/i.test(q.yearTag || ''); }
    function examOf(q) { var m = String(q.yearTag || '').toUpperCase().match(/WAEC|NECO|JAMB/); return m ? m[0] : ''; }
    function fillExamSelect() {
      var sel = $('#rqExam'); if (!sel) return;
      var keep = sel.value || 'all';
      var present = {};
      all.forEach(function (q) { if ((q.status || 'published') === 'draft') { var ex = examOf(q); if (ex) present[ex] = true; } });
      var opts = ['<option value="all">All exams</option>'];
      ['WAEC', 'NECO', 'JAMB'].forEach(function (ex) { if (present[ex]) opts.push('<option value="' + ex + '">' + ex + '</option>'); });
      sel.innerHTML = opts.join('');
      sel.value = (keep === 'all' || present[keep]) ? keep : 'all';
    }
    function computeQueue() {
      var sidEl = $('#rqSubject'), examEl = $('#rqExam'), incEl = $('#rqIncludeAi');
      var sid = sidEl ? sidEl.value : 'all';
      var exam = examEl ? examEl.value : 'all';
      var includeAi = incEl ? incEl.checked : false;
      queue = all.filter(function (q) {
        if ((q.status || 'published') !== 'draft') return false;
        if (!includeAi && !isPastPaper(q)) return false;
        if (sid !== 'all' && q.subjectId !== sid) return false;
        if (exam !== 'all' && examOf(q) !== exam) return false;
        return true;
      });
      if (idx >= queue.length) idx = Math.max(0, queue.length - 1);
      if (idx < 0) idx = 0;
    }
    function current() { return queue[idx] || null; }
    function setBusy(on) {
      busy = on;
      var card = $('#rqCard');
      if (card) $all('button', card).forEach(function (b) { b.disabled = on; });
    }
    function cardHTML(q) {
      var sourceHtml = '';
      if (q.source || q.sourceUrl) {
        var srcText = q.source || q.sourceUrl;
        if (q.sourceUrl && /^https?:\/\//i.test(q.sourceUrl)) sourceHtml = '<p class="small muted rq-source">Source: <a href="' + esc(q.sourceUrl) + '" target="_blank" rel="noopener">' + esc(srcText) + '</a></p>';
        else sourceHtml = '<p class="small muted rq-source">Source: ' + esc(srcText) + '</p>';
      }
      var optsHtml = (q.options || []).map(function (o, i) {
        var correct = i === q.answer;
        var letter = 'ABCD'[i] || String(i + 1);
        return '<div class="rq-opt' + (correct ? ' is-correct' : '') + '"><span class="tag' + (correct ? ' ok' : '') + '">' + esc(letter) + '</span><span class="rq-opt-text">' + esc(o) + (correct ? ' <strong>(correct)</strong>' : '') + '</span></div>';
      }).join('');
      var answerOpts = (q.options || []).map(function (o, i) {
        var letter = 'ABCD'[i] || String(i + 1);
        return '<option value="' + i + '"' + (i === q.answer ? ' selected' : '') + '>' + esc(letter) + '. ' + esc(String(o).slice(0, 80)) + '</option>';
      }).join('');
      return '<article class="card q-row rq-card" id="rqCard" data-qid="' + esc(q.id) + '">' +
        '<p style="display:flex;gap:6px;flex-wrap:wrap;margin:0 0 10px"><span class="tag">' + esc(subjectName(q.subjectId)) + '</span><span class="tag">' + esc(topicName(q.subjectId, q.topicId)) + '</span>' +
        (q.yearTag ? '<span class="tag alt">' + esc(q.yearTag) + '</span>' : '') +
        (q.difficulty ? '<span class="tag alt">' + esc(q.difficulty) + '</span>' : '') + statusTag(q.status || 'draft') + '</p>' +
        sourceHtml +
        '<p class="q-stem rq-stem">' + esc(q.q) + '</p>' +
        '<div class="rq-opts">' + optsHtml + '</div>' +
        (q.explanation ? '<p class="rq-expl"><strong>Explanation:</strong> ' + esc(q.explanation) + '</p>' : '<p class="rq-expl muted"><strong>Explanation:</strong> No explanation provided.</p>') +
        (q.difficulty ? '<p class="small muted" style="margin:0 0 10px">Difficulty: ' + esc(q.difficulty) + '</p>' : '') +
        '<div class="rq-answer-row"><div class="field" style="margin:0;flex:1;min-width:200px"><label class="flabel" for="rqAnswer">Correct answer</label><select class="text-input" id="rqAnswer">' + answerOpts + '</select></div>' +
        '<button type="button" class="btn btn-ghost btn-sm" id="rqSaveAnswer">Save answer</button></div>' +
        '<div class="field" style="margin:14px 0 0"><label class="flabel" for="rqFlagReason">Flag reason</label><input class="text-input" id="rqFlagReason" type="text" placeholder="Tell the teacher why this needs attention (optional)…"></div>' +
        '<div class="actions rq-actions">' +
        '<button type="button" class="btn btn-ghost btn-sm" id="rqBack"' + (idx === 0 ? ' disabled' : '') + '>Back</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" id="rqSkip"' + (idx >= queue.length - 1 ? ' disabled' : '') + '>Skip</button>' +
        '<button type="button" class="btn btn-danger-ghost btn-sm" id="rqFlag">Flag for teacher</button>' +
        '<button type="button" class="btn btn-primary btn-sm" id="rqApprove">Approve &amp; publish</button>' +
        '</div>' +
        '<p class="small muted rq-hint">Keyboard: <strong>A</strong> approve · <strong>F</strong> flag · <strong>→</strong> skip · <strong>←</strong> back</p>' +
        '</article>';
    }
    function renderCard() {
      var body = $('#rqBody'), prog = $('#rqProgress');
      if (!body || !prog) return;
      if (!queue.length) {
        prog.textContent = 'Card 0 of 0 · ' + publishedSession + ' published this session · ' + flaggedSession + ' flagged';
        body.innerHTML = '<div class="empty-state rq-empty"><h3>Queue clear</h3><p>No draft past-paper questions are waiting with these filters. This session: ' + publishedSession + ' published · ' + flaggedSession + ' flagged.</p><p class="actions" style="justify-content:center"><a class="btn btn-primary btn-sm" href="#/admin/questions">Question bank</a></p></div>';
        return;
      }
      if (idx < 0) idx = 0;
      if (idx >= queue.length) idx = queue.length - 1;
      var q = current();
      prog.textContent = 'Card ' + (idx + 1) + ' of ' + queue.length + ' · ' + publishedSession + ' published this session · ' + flaggedSession + ' flagged';
      body.innerHTML = cardHTML(q);
      var bApprove = $('#rqApprove'); if (bApprove) bApprove.addEventListener('click', approve);
      var bFlag = $('#rqFlag'); if (bFlag) bFlag.addEventListener('click', flagCurrent);
      var bSkip = $('#rqSkip'); if (bSkip) bSkip.addEventListener('click', skip);
      var bBack = $('#rqBack'); if (bBack) bBack.addEventListener('click', goBack);
      var bSave = $('#rqSaveAnswer'); if (bSave) bSave.addEventListener('click', saveAnswer);
    }
    function approve() {
      var q = current(); if (busy || !q) return;
      setBusy(true);
      apiFetch('/api/admin/questions/' + encodeURIComponent(q.id), { method: 'PATCH', body: { status: 'published' } }).then(function () {
        q.status = 'published';
        queue.splice(idx, 1);
        publishedSession++;
        if (idx >= queue.length) idx = Math.max(0, queue.length - 1);
        busy = false;
        setMsg('ok', 'Published <strong>' + esc(q.yearTag || 'question') + '</strong>. ' + (queue.length ? 'Next card is ready.' : 'Queue clear for these filters.'));
        renderCard();
      }).catch(function (err) {
        busy = false;
        setMsg('err', 'Could not publish: ' + esc(err.message || 'error'));
        setBusy(false);
      });
    }
    function flagCurrent() {
      var q = current(); if (busy || !q) return;
      var reasonEl = $('#rqFlagReason');
      var reason = reasonEl ? reasonEl.value.trim() : '';
      setBusy(true);
      apiFetch('/api/admin/questions/' + encodeURIComponent(q.id), { method: 'PATCH', body: { status: 'flagged', flagReason: reason } }).then(function () {
        q.status = 'flagged'; q.flagReason = reason;
        queue.splice(idx, 1);
        flaggedSession++;
        if (idx >= queue.length) idx = Math.max(0, queue.length - 1);
        busy = false;
        setMsg('ok', 'Flagged for a teacher. ' + (queue.length ? 'Next card is ready.' : 'Queue clear for these filters.'));
        renderCard();
      }).catch(function (err) {
        busy = false;
        setMsg('err', 'Could not flag: ' + esc(err.message || 'error'));
        setBusy(false);
      });
    }
    function skip() { if (busy || !queue.length) return; if (idx < queue.length - 1) idx++; renderCard(); }
    function goBack() { if (busy || !queue.length) return; if (idx > 0) idx--; renderCard(); }
    function saveAnswer() {
      var q = current(); if (busy || !q) return;
      var sel = $('#rqAnswer'); if (!sel) return;
      var v = parseInt(sel.value, 10);
      if (isNaN(v) || v < 0 || v >= (q.options || []).length) { setMsg('err', 'Choose a correct answer first.'); return; }
      setBusy(true);
      apiFetch('/api/admin/questions/' + encodeURIComponent(q.id), { method: 'PATCH', body: { answer: v } }).then(function () {
        q.answer = v;
        busy = false;
        setMsg('ok', 'Correct answer saved (' + esc('ABCD'[v] || String(v + 1)) + '). You can approve when ready.');
        renderCard();
      }).catch(function (err) {
        busy = false;
        setMsg('err', 'Could not save the answer: ' + esc(err.message || 'error'));
        setBusy(false);
      });
    }
    function onFilterChange() { idx = 0; setMsg('', ''); computeQueue(); renderCard(); }
    var subjSel = $('#rqSubject'), examSel = $('#rqExam'), incChk = $('#rqIncludeAi');
    if (subjSel) subjSel.addEventListener('change', onFilterChange);
    if (examSel) examSel.addEventListener('change', onFilterChange);
    if (incChk) incChk.addEventListener('change', onFilterChange);
    function onKey(ev) {
      if (!document.getElementById('rqBody')) {
        if (window.__rqReviewKey === onKey) document.removeEventListener('keydown', onKey);
        return;
      }
      var tag = ev.target && ev.target.tagName ? ev.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || (ev.target && ev.target.isContentEditable)) return;
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
      if (ev.key === 'ArrowRight') { ev.preventDefault(); skip(); }
      else if (ev.key === 'ArrowLeft') { ev.preventDefault(); goBack(); }
      else if (ev.key === 'a' || ev.key === 'A') { ev.preventDefault(); approve(); }
      else if (ev.key === 'f' || ev.key === 'F') { ev.preventDefault(); flagCurrent(); }
    }
    if (window.__rqReviewKey) document.removeEventListener('keydown', window.__rqReviewKey);
    window.__rqReviewKey = onKey;
    document.addEventListener('keydown', onKey);
    apiFetch('/api/admin/questions').then(function (r) {
      if (!document.getElementById('rqBody')) return;
      all = r.questions || [];
      fillExamSelect();
      idx = 0;
      computeQueue();
      renderCard();
    }).catch(function (err) {
      var body = $('#rqBody');
      if (body) body.innerHTML = notice('err', 'Could not load the review queue: ' + esc(err.message || 'error')) + '<p><button class="btn btn-primary btn-sm" type="button" id="rqRetry">Retry</button></p>';
      var prog2 = $('#rqProgress'); if (prog2) prog2.textContent = 'Card 0 of 0 · ' + publishedSession + ' published this session · ' + flaggedSession + ' flagged';
      var retry = $('#rqRetry'); if (retry) retry.addEventListener('click', viewAdminReview);
    });
  }

  /* ---------- Router ---------- */
  function route() {
    var hash = location.hash || '#/';
    var path = hash.replace(/^#\/?/, '').split('?')[0];
    var parts = path.split('/').filter(Boolean);
    var qs = new URLSearchParams((hash.split('?')[1] || ''));
    if (!tourNavigating) clearTour();
    document.body.classList.toggle('on-welcome', parts[0] === 'welcome');
    if (parts.length === 0) {
      if (!user && !seenAdvert()) { goWelcome(); return; }
      viewHome(); return;
    }
    if (parts[0] === 'welcome') {
      if (user || seenAdvert()) { location.hash = '#/'; return; }
      viewWelcome(); return;
    }
    if (parts[0] === 'courses' && parts.length === 1) { viewCourses(); return; }
    if (parts[0] === 'courses' && parts[1]) { viewCourse(parts[1]); return; }
    if (parts[0] === 'subjects' && parts[1] && parts[2] === 'topics' && parts[3] && parts[4] && parts[4].split('?')[0] === 'test') { viewLessonTest(parts[1], parts[3], qs); return; }
    if (parts[0] === 'subjects' && parts[1] && parts[2] === 'topics' && parts[3]) { viewTopic(parts[1], parts[3], qs); return; }
    if (parts[0] === 'subjects' && parts[1] && parts[2] === 'mock') { viewMock(parts[1], qs); return; }
    if (parts[0] === 'subjects' && parts[1]) { viewSubject(parts[1], qs); return; }
    if (parts[0] === 'practice') { viewPractice(); return; }
    if (parts[0] === 'progress') { viewProgress(); return; }
    if (parts[0] === 'login') { viewLogin(qs); return; }
    if (parts[0] === 'signup') { viewSignup(qs); return; }
    if (parts[0] === 'onboarding') { viewOnboarding(); return; }
    if (parts[0] === 'admin' && parts[1] === 'questions') { viewAdminQuestions(qs); return; }
    if (parts[0] === 'admin' && parts[1] === 'users') { viewAdminUsers(); return; }
    if (parts[0] === 'admin' && parts[1] === 'reports') { viewAdminReports(); return; }
    if (parts[0] === 'admin' && parts[1] === 'chats') { viewAdminChats(); return; }
    if (parts[0] === 'chat') { viewChat(qs); return; }
    if (parts[0] === 'admin' && parts[1] === 'classes') { viewAdminClasses(); return; }
    if (parts[0] === 'admin' && parts[1] === 'lessons') { viewAdminLessons(); return; }
    if (parts[0] === 'admin' && parts[1] === 'review') { viewAdminReview(); return; }
    if (parts[0] === 'admin') { viewAdmin(); return; }
    if (parts[0] === 'settings') { viewSettings(); return; }
    if (parts[0] === 'classes') { viewMyClasses(); return; }
    if (parts[0] === 'labs') { viewLabs(); return; }
    if (parts[0] === 'lab' && parts[1]) { viewLab(parts[1]); return; }
    if (parts[0] === 'session') { viewSession(); return; }
    viewHome();
  }

  var replay = $('#tourReplayBtn');
  if (replay) replay.addEventListener('click', startTour);

  /* ---------- Boot: optional backend (catalog + session), offline fallback ---------- */
  async function boot() {
    try { var th0 = localStorage.getItem('scienceprep_theme_v1'); if (th0) document.documentElement.setAttribute('data-theme', th0); } catch (e) {}
    try {
      var man = await fetch('assets/videos/manifest.json').then(function (r) { return r.ok ? r.json() : null; });
      if (Array.isArray(man)) man.forEach(function (e) { if (e && e.topicId) VIDEO_MANIFEST[e.topicId] = e; });
      else if (man && typeof man === 'object') VIDEO_MANIFEST = man;
      var lman = await fetch('assets/videos/live-manifest.json').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
      if (Array.isArray(lman)) lman.forEach(function (e) { if (e && e.topicId) LIVE_MANIFEST[e.topicId] = e; });
      var pman = await fetch('assets/images/manifest.json').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
      if (pman && typeof pman === 'object') PIC_MANIFEST = pman;
    } catch (e) { /* no lesson videos yet */ }
    try {
      var h = await apiFetch('/api/health', { timeout: 2500 });
      if (h && h.ok) {
        apiMode = true;
        try {
          var cat = await apiFetch('/api/catalog', { timeout: 6000 });
          if (cat && cat.subjects && cat.faculties) DATA = cat;
        } catch (e) { /* keep embedded catalog */ }
        await restoreSession();
      }
    } catch (e) { apiMode = false; }
    document.addEventListener('click', function (e) {
    var panel = $('#notifPanel');
    if (panel && !panel.hidden) {
      var wrap = panel.closest('.bell-wrap');
      if (wrap && !wrap.contains(e.target)) panel.hidden = true;
    }
    var rb = e.target.closest ? e.target.closest('[data-report-q]') : null;
    if (rb) openReportDialog(rb.getAttribute('data-report-q'), rb.getAttribute('data-report-label') || '');
    var smBtn = e.target.closest ? e.target.closest('[data-student-mode]') : null;
    if (smBtn) {
      setStudentMode(true);
      location.hash = '#/';
      location.reload();
    }
  });
  window.addEventListener('hashchange', route);
    route();
    try {
      var installEl = $('#installPopup');
      var installDismissBtn = $('#installDismissBtn');
      if (installDismissBtn) installDismissBtn.addEventListener('click', function () {
        try { localStorage.setItem(LS_INSTALL_DISMISSED, String(Date.now() + 7 * 24 * 60 * 60 * 1000)); } catch (err) {}
        var el = $('#installPopup');
        if (el) el.hidden = true;
      });
      var apkBtn = $('#installApkBtn');
      if (apkBtn) { apkBtn.href = APK_URL; apkBtn.target = '_blank'; apkBtn.rel = 'noopener'; }
      if (installEl) {
        var dismissedUntil = 0;
        try { dismissedUntil = parseInt(localStorage.getItem(LS_INSTALL_DISMISSED) || '0', 10) || 0; } catch (err) {}
        if (window.matchMedia && window.matchMedia('(max-width: 768px)').matches && Date.now() >= dismissedUntil) {
          setTimeout(function () { installEl.hidden = false; }, 2500);
        }
      }
    } catch (e) {}
    if (user && !tourSeenForRole(tourRoleForUser())) {
      setTimeout(startTour, 900);
    }
  }
  boot();
})();
