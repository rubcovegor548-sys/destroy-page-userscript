// ==UserScript==
// @name         Destroy Page (local physics) v2
// @namespace    local.destroy
// @version      2.0
// @description  Cursor-driven destruction with full-page clone, physics, collisions, chain reaction. Toggle Alt+E.
// @match        *://*/*
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  const CONFIG = window.DP_CONFIG || {
    cloneMode: true,
    maxAreaRatio: 0.6,
    gravity: 0.9,
    chainReaction: true,
    sliceOnDetach: true,
    sliceCount: 5,
    selector: null
  };

  const SKIP = new Set(['HTML','BODY','SCRIPT','STYLE','HEAD','META','LINK','VIDEO','AUDIO','IFRAME','INPUT','TEXTAREA','SELECT','CANVAS']);
  const bodies = [];
  let active = false, rafId = null, styleEl = null, stage = null, originalSnapshot = null;

  function rectsOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  function enable() {
    if (active) return;
    active = true;

    styleEl = document.createElement('style');
    styleEl.textContent = `
      #dp-stage { position: fixed; inset: 0; z-index: 2147482000; pointer-events: none; overflow: hidden; }
      .dp-body { position: fixed !important; margin: 0 !important; pointer-events: none !important; z-index: 2147483000 !important; will-change: transform; transition: none !important; }
      .dp-slice { position: fixed !important; pointer-events: none !important; z-index: 2147483001 !important; will-change: transform; overflow: hidden; }
    `;
    document.head.appendChild(styleEl);

    if (CONFIG.cloneMode) {
      stage = document.createElement('div');
      stage.id = 'dp-stage';
      document.body.appendChild(stage);

      const clone = document.body.cloneNode(true);
      clone.querySelectorAll('script, #dp-stage, .dp-body, .dp-slice').forEach(n => n.remove());
      clone.style.position = 'relative';
      clone.style.margin = '0';
      originalSnapshot = document.body.style.opacity;
      document.body.style.opacity = '0';
      stage.appendChild(clone);
    }

    document.addEventListener('mousemove', onMove, { passive: true });
    document.addEventListener('click', onClick, true);
    rafId = requestAnimationFrame(tick);
  }

  function disable() {
    if (!active) return;
    active = false;
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('click', onClick, true);
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;
    bodies.length = 0;
    if (stage) { stage.remove(); stage = null; }
    if (originalSnapshot !== null) {
      document.body.style.opacity = originalSnapshot;
      originalSnapshot = null;
    }
    if (styleEl) { styleEl.remove(); styleEl = null; }
  }

  function toggle() { active ? disable() : enable(); }

  function detach(el, mouseX, mouseY, power = 1) {
    if (!el || SKIP.has(el.tagName)) return;
    if (el.classList.contains('dp-body') || el.classList.contains('dp-slice')) return;
    if (CONFIG.selector && !el.matches(CONFIG.selector)) return;

    const rect = el.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 4) return;
    if (rect.width * rect.height > window.innerWidth * window.innerHeight * CONFIG.maxAreaRatio) return;

    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = cx - mouseX;
    const dy = cy - mouseY;
    const dist = Math.max(1, Math.hypot(dx, dy));

    if (CONFIG.sliceOnDetach && rect.height > 20) {
      const n = CONFIG.sliceCount;
      const sliceH = rect.height / n;
      for (let i = 0; i < n; i++) {
        const slice = el.cloneNode(true);
        slice.classList.add('dp-slice');
        Object.assign(slice.style, {
          left: rect.left + 'px',
          top: (rect.top + i * sliceH) + 'px',
          width: rect.width + 'px',
          height: sliceH + 'px',
          clipPath: `inset(${i * sliceH}px 0 ${rect.height - (i + 1) * sliceH}px 0)`,
          transform: 'translate(0,0) rotate(0deg)'
        });
        (stage || document.body).appendChild(slice);

        bodies.push({
          el: slice, x: rect.left, y: rect.top + i * sliceH,
          vx: (dx / dist) * (6 + Math.random() * 6) * power,
          vy: (dy / dist) * (6 + Math.random() * 6) * power - 4,
          rot: 0, vr: (Math.random() - 0.5) * 10 * power,
          w: rect.width, h: sliceH
        });
      }
      el.style.visibility = 'hidden';
    } else {
      const clone = el.cloneNode(true);
      clone.classList.add('dp-body');
      Object.assign(clone.style, {
        left: rect.left + 'px', top: rect.top + 'px',
        width: rect.width + 'px', height: rect.height + 'px',
        transform: 'translate(0,0) rotate(0deg)'
      });
      (stage || document.body).appendChild(clone);
      el.style.visibility = 'hidden';

      bodies.push({
        el: clone, x: rect.left, y: rect.top,
        vx: (dx / dist) * (6 + Math.random() * 6) * power,
        vy: (dy / dist) * (6 + Math.random() * 6) * power - 4,
        rot: 0, vr: (Math.random() - 0.5) * 8 * power,
        w: rect.width, h: rect.height
      });
    }
  }

  function onMove(e) {
    if (!active) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el) return;
    let target = el;
    while (target && (SKIP.has(target.tagName) || target.classList.contains('dp-body') || target.classList.contains('dp-slice'))) {
      target = target.parentElement;
    }
    if (!target || target === document.body || target === document.documentElement) return;
    const speed = Math.hypot(e.movementX, e.movementY);
    if (speed > 3 && Math.random() < Math.min(0.35, speed / 120)) {
      detach(target, e.clientX, e.clientY, Math.min(2, speed / 25));
    }
  }

  function onClick(e) {
    if (!active) return;
    const R = 260;
    for (const b of bodies) {
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      const dx = cx - e.clientX, dy = cy - e.clientY;
      const d = Math.hypot(dx, dy);
      if (d < R) {
        const f = (1 - d / R) * 30;
        b.vx += (dx / (d || 1)) * f;
        b.vy += (dy / (d || 1)) * f - 6;
        b.vr += (Math.random() - 0.5) * 20;
      }
    }
    spawnParticles(e.clientX, e.clientY);
  }

  function spawnParticles(x, y) {
    const n = 18;
    for (let i = 0; i < n; i++) {
      const p = document.createElement('div');
      const size = 2 + Math.random() * 5;
      Object.assign(p.style, {
        position: 'fixed', left: x + 'px', top: y + 'px',
        width: size + 'px', height: size + 'px',
        background: `hsl(${Math.random()*360},100%,60%)`,
        borderRadius: '50%', pointerEvents: 'none', zIndex: 2147483647,
        transition: 'transform 0.7s cubic-bezier(.2,.8,.2,1), opacity 0.7s ease-out',
        opacity: '1'
      });
      document.body.appendChild(p);
      requestAnimationFrame(() => {
        const dx = (Math.random() - 0.5) * 300;
        const dy = (Math.random() - 0.5) * 300;
        p.style.transform = `translate(${dx}px, ${dy}px) scale(0.2)`;
        p.style.opacity = '0';
      });
      setTimeout(() => p.remove(), 800);
    }
  }

  function tick() {
    if (!active) return;
    for (let i = bodies.length - 1; i >= 0; i--) {
      const b = bodies[i];
      b.vy += CONFIG.gravity;
      b.vx *= 0.995;
      b.x += b.vx;
      b.y += b.vy;
      b.rot += b.vr;

      for (let j = 0; j < bodies.length; j++) {
        if (i === j) continue;
        const o = bodies[j];
        if (rectsOverlap(b, o)) {
          const dx = (b.x + b.w / 2) - (o.x + o.w / 2);
          const dy = (b.y + b.h / 2) - (o.y + o.h / 2);
          const d = Math.max(1, Math.hypot(dx, dy));
          const push = 2;
          b.vx += (dx / d) * push;
          b.vy += (dy / d) * push;
          o.vx -= (dx / d) * push;
          o.vy -= (dy / d) * push;
        }
      }

      b.el.style.left = b.x + 'px';
      b.el.style.top = b.y + 'px';
      b.el.style.transform = `rotate(${b.rot}deg)`;

      if (b.y > window.innerHeight + 200 || b.x < -300 || b.x > window.innerWidth + 300) {
        b.el.remove();
        bodies.splice(i, 1);
      }
    }
    rafId = requestAnimationFrame(tick);
  }

  const btn = document.createElement('button');
  btn.textContent = '💥 Destroy v2';
  Object.assign(btn.style, {
    position: 'fixed', right: '16px', bottom: '16px', zIndex: 2147483647,
    padding: '8px 12px', background: '#111', color: '#f55',
    border: '1px solid #f55', borderRadius: '8px',
    fontFamily: 'monospace', fontSize: '12px', cursor: 'pointer', opacity: '0.75'
  });
  btn.addEventListener('click', toggle);
  document.body.appendChild(btn);

  window.addEventListener('keydown', (e) => {
    if (e.altKey && e.key.toLowerCase() === 'e') toggle();
  });
})();
