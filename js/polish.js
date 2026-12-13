(function () {
  'use strict';
  function isReduced() {
    try { if (localStorage.getItem('scienceprep_motion_v1') === 'reduce') return true; } catch (e) {}
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }
  var finePointer = !!(window.matchMedia && window.matchMedia('(pointer: fine)').matches);

  /* ---------- Reveal on scroll ---------- */
  var revealIO = null;
  if ('IntersectionObserver' in window) {
    revealIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          en.target.classList.add('revealed');
          revealIO.unobserve(en.target);
        }
      });
    }, { threshold: 0.12 });
  }
  function countUp(el) {
    if (isReduced()) return;
    var raw = (el.textContent || '').trim();
    var m = raw.match(/^([\d,]+)(%?)$/);
    if (!m) return;
    var target = parseInt(m[1].replace(/,/g, ''), 10);
    if (!target || target > 100000) return;
    var suffix = m[2] || '';
    var t0 = performance.now(), dur = 750;
    function frame(now) {
      var p = Math.min(1, (now - t0) / dur);
      var eased = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(target * eased).toLocaleString() + suffix;
      if (p < 1) requestAnimationFrame(frame);
      else el.textContent = raw;
    }
    requestAnimationFrame(frame);
  }
  var countIO = null;
  if ('IntersectionObserver' in window) {
    countIO = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { countUp(en.target); countIO.unobserve(en.target); }
      });
    }, { threshold: 0.4 });
  }
  function armReveals(scope) {
    if (!scope || !scope.querySelectorAll) return;
    var els = scope.querySelectorAll('.card,.q-row,.row-item,.kpi,.welcome-feat,.set-card,.lesson-copy,.quick-tile,.donut-card,.chart-card');
    if (isReduced() || !revealIO) {
      scope.querySelectorAll('.kpi .v').forEach(function (el) { if (!el.dataset.countArmed) { el.dataset.countArmed = '1'; } });
      return;
    }
    var idx = 0;
    els.forEach(function (el) {
      if (!el.dataset.revealArmed) {
        el.dataset.revealArmed = '1';
        el.setAttribute('data-reveal', '');
        el.style.transitionDelay = (Math.min(idx % 6, 5) * 45) + 'ms';
        idx++;
        revealIO.observe(el);
        setTimeout(function () { el.style.transitionDelay = ''; }, 1000);
      }
    });
    if (countIO) scope.querySelectorAll('.kpi .v').forEach(function (el) {
      if (!el.dataset.countArmed) { el.dataset.countArmed = '1'; countIO.observe(el); }
    });
  }

  /* ---------- Welcome marquee ---------- */
  function ensureMarquee() {
    var hero = document.querySelector('.welcome-hero');
    if (!hero || document.querySelector('.promo-marquee')) return;
    var items = ['WAEC', 'NECO', 'JAMB pattern', '9,000+ questions', 'Lesson films', 'Instant feedback', 'Smart Timer mocks', 'Progress tracking'];
    var seq = items.map(function (t) { return '<span>' + t + '</span><span aria-hidden="true">✦</span>'; }).join('');
    var div = document.createElement('div');
    div.className = 'promo-marquee';
    div.setAttribute('aria-hidden', 'true');
    div.innerHTML = '<div class="marquee-track"><span>' + seq + '</span><span>' + seq + '</span></div>';
    hero.insertAdjacentElement('afterend', div);
  }

  /* ---------- Pointer FX: magnetic buttons, card tilt, hero glow ---------- */
  var magEl = null, tiltEl = null;
  function resetFX() {
    if (magEl) { magEl.style.transform = ''; magEl = null; }
    if (tiltEl) { tiltEl.style.transform = ''; tiltEl = null; }
  }
  document.addEventListener('pointermove', function (e) {
    if (isReduced() || !finePointer) return;
    var t = e.target;
    if (!t || !t.closest) { resetFX(); return; }
    var hero = t.closest('.hero');
    if (hero) {
      var r = hero.getBoundingClientRect();
      hero.style.setProperty('--mx', ((e.clientX - r.left) / r.width * 100) + '%');
      hero.style.setProperty('--my', ((e.clientY - r.top) / r.height * 100) + '%');
    }
    var btn = t.closest('.btn-primary');
    if (btn !== magEl) {
      if (magEl) magEl.style.transform = '';
      magEl = btn;
    }
    if (btn) {
      var br = btn.getBoundingClientRect();
      var dx = (e.clientX - (br.left + br.width / 2)) * 0.16;
      var dy = (e.clientY - (br.top + br.height / 2)) * 0.22;
      dx = Math.max(-6, Math.min(6, dx)); dy = Math.max(-4, Math.min(4, dy));
      btn.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
    }
    var card = t.closest('a.card,.quick-tile');
    if (card !== tiltEl) {
      if (tiltEl) tiltEl.style.transform = '';
      tiltEl = card;
    }
    if (card) {
      var cr = card.getBoundingClientRect();
      var px = (e.clientX - cr.left) / cr.width - 0.5;
      var py = (e.clientY - cr.top) / cr.height - 0.5;
      card.style.transform = 'translateY(-2px) perspective(700px) rotateX(' + (-py * 5) + 'deg) rotateY(' + (px * 5) + 'deg)';
    }
  });
  document.addEventListener('pointerout', function (e) {
    if (!e.relatedTarget) resetFX();
  });

  /* ---------- Spark burst on correct answers ---------- */
  function burst(el) {
    if (isReduced()) return;
    var r = el.getBoundingClientRect();
    if (!r.width) return;
    for (var i = 0; i < 14; i++) {
      var s = document.createElement('span');
      s.className = 'spark-p';
      var ang = (i / 14) * Math.PI * 2 + Math.random() * 0.5;
      var dist = 34 + Math.random() * 58;
      s.style.left = '26px';
      s.style.top = '20px';
      s.style.background = i % 3 === 0 ? 'var(--amber)' : (i % 3 === 1 ? 'var(--green-bright)' : 'var(--gold)');
      s.style.setProperty('--dx', Math.cos(ang) * dist + 'px');
      s.style.setProperty('--dy', Math.sin(ang) * dist + 'px');
      el.appendChild(s);
      setTimeout(function (node) { node.remove(); }, 780, s);
    }
  }

  function init() {
    var app = document.getElementById('app');
    if (!app) return;
    armReveals(app);
    ensureMarquee();
    var mo = new MutationObserver(function (muts) {
      armReveals(app);
      ensureMarquee();
      muts.forEach(function (m) {
        m.addedNodes.forEach(function (n) {
          if (n.nodeType === 1) {
            var ok = n.classList && n.classList.contains('feedback') && n.classList.contains('ok') ? n
              : (n.querySelector ? n.querySelector('.feedback.ok') : null);
            if (ok) burst(ok);
          }
        });
      });
    });
    mo.observe(app, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
