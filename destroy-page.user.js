// ==UserScript==
// @name         Destroy Page — Chunk Eater v6.1
// @namespace    local.destroy.chunks
// @version      6.1
// @description  Cursor bites small ragged chunks out of the page. No hiding of whole page. Toggle Alt+E.
// @match        *://*/*
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  const CONFIG = window.DP_CONFIG || {
    biteRadius: 70,
    biteEvery: 12,
    cellSize: 28,          // размер решётки дробления
    gravity: 0.8,
    friction: 0.99,
    restitution: 0.4,
    maxAreaRatio: 0.45
  };

  const SKIP = new Set(['HTML','BODY','SCRIPT','STYLE','HEAD','META','LINK','VIDEO','AUDIO','IFRAME','INPUT','TEXTAREA','SELECT','CANVAS']);
  const chunks = [];
  const detached = new WeakSet();
  let active = false;
  let rafId = null;
  let styleEl = null;
  let lastX = 0, lastY = 0, moved = 0;

  function raggedPolygon() {
    const pts = [];
    const n = 8 + Math.floor(Math.random() * 6);
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2;
      const r = 35 + Math.random() * 18;
      const x = 50 + Math.cos(ang) * r;
      const y = 50 + Math.sin(ang) * r;
      pts.push(`${x.toFixed(1)}% ${y.toFixed(1)}%`);
    }
    return `polygon(${pts.join(',')})`;
  }

  // Режем элемент на мелкие куски
  function shatterElement(el, mouseX, mouseY) {
    if (!el || SKIP.has(el.tagName)) return;
    if (detached.has(el)) return;

    const rect = el.getBoundingClientRect();
    if (rect.width < 6 || rect.height < 6) return;
    if (rect.width * rect.height > window.innerWidth * window.innerHeight * CONFIG.maxAreaRatio) return;

    detached.add(el);

    // Сколько кусков создаём вокруг точки укуса
    const cs = CONFIG.cellSize;
    const startX = Math.max(rect.left, mouseX - CONFIG.biteRadius);
    const endX = Math.min(rect.right, mouseX + CONFIG.biteRadius);
    const startY = Math.max(rect.top, mouseY - CONFIG.biteRadius);
    const endY = Math.min(rect.bottom, mouseY + CONFIG.biteRadius);

    for (let y = startY; y < endY; y += cs) {
      for (let x = startX; x < endX; x += cs) {
        const cw = Math.min(cs, rect.right - x);
        const ch = Math.min(cs, rect.bottom - y);
        if (cw < 3 || ch < 3) continue;

        // Создаём клон всего элемента, но показываем только нужный фрагмент
        // (упрощённо: клон с clip-path и сдвигом фона через transform)
        const clone = el.cloneNode(true);
        clone.querySelectorAll('script,style').forEach(n => n.remove());
        clone.dataset.dpChunk = '1';
        clone.classList.add('dp-chunk');

        const poly = raggedPolygon();
        Object.assign(clone.style, {
          position: 'fixed',
          left: x + 'px',
          top: y + 'px',
          width: cw + 'px',
          height: ch + 'px',
          overflow: 'hidden',
          margin: '0',
          pointerEvents: 'none',
          zIndex: '2147483000',
          transform: 'translate(0,0) rotate(0deg)',
          clipPath: poly,
          webkitClipPath: poly,
          willChange: 'transform',
          // сдвигаем содержимое, чтобы внутри куска был нужный фрагмент
          // (визуально имитация, т.к. clone содержит весь элемент)
          background: 'transparent'
        });

        // Компенсируем смещение: вложенный контент клона сдвигаем на -x,-y
        // чтобы в маленьком окне был виден нужный кусок.
        // Но так как clone содержит весь элемент, применим transform к его детям.
        const inner = document.createElement('div');
        inner.style.position = 'absolute';
        inner.style.left = (-(x - rect.left)) + 'px';
        inner.style.top = (-(y - rect.top)) + 'px';
        inner.style.width = rect.width + 'px';
        inner.style.height = rect.height + 'px';
        while (clone.firstChild) inner.appendChild(clone.firstChild);
        clone.appendChild(inner);

        document.body.appendChild(clone);

        // Импульс
        const dx = (x + cw/2) - mouseX;
        const dy = (y + ch/2) - mouseY;
        const dist = Math.max(1, Math.hypot(dx, dy));
        const power = 1 + Math.random() * 1.5;

        chunks.push({
          el: clone,
          x, y,
          vx: (dx / dist) * (4 + Math.random() * 4) * power,
          vy: (dy / dist) * (4 + Math.random() * 4) * power - 2,
          rot: 0,
          vr: (Math.random() - 0.5) * 14 * power,
          w: cw, h: ch
        });
      }
    }

    // Скрываем оригинал
    el.style.visibility = 'hidden';
  }

  function findTarget(x, y) {
    let el = document.elementFromPoint(x, y);
    while (el && (SKIP.has(el.tagName) || el.classList.contains('dp-chunk'))) {
      el = el.parentElement;
    }
    if (!el || el === document.body || el === document.documentElement) return null;
    return el;
  }

  function onMove(e) {
    if (!active) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    moved += Math.hypot(dx, dy);
    lastX = e.clientX; lastY = e.clientY;

    if (moved < CONFIG.biteEvery) return;
    moved = 0;

    const target = findTarget(e.clientX, e.clientY);
    if (!target) return;
    shatterElement(target, e.clientX, e.clientY);
  }

  function onClick(e) {
    if (!active) return;
    if (e.target && e.target.closest('#dp-toggle-btn')) return;
    const R = 260;
    for (const c of chunks) {
      const cx = c.x + c.w / 2;
      const cy = c.y + c.h / 2;
      const dx = cx - e.clientX;
      const dy = cy - e.clientY;
      const d = Math.hypot(dx, dy);
      if (d < R) {
        const f = (1 - d / R) * 25;
        c.vx += (dx / d || 0) * f;
        c.vy += (dy / d || 0) * f - 6;
        c.vr += (Math.random() - 0.5) * 25;
      }
    }
  }

  function tick() {
    if (!active) return;
    const H = window.innerHeight;

    for (let i = chunks.length - 1; i >= 0; i--) {
      const c = chunks[i];
      c.vy += CONFIG.gravity;
      c.vx *= CONFIG.friction;
      c.vy *= CONFIG.friction;
      c.x += c.vx;
      c.y += c.vy;
      c.rot += c.vr;

      if (c.y + c.h > H) {
        c.y = H - c.h;
        c.vy *= -CONFIG.restitution;
        c.vx *= 0.8;
        c.vr *= 0.7;
        if (Math.abs(c.vy) < 1) c.vy = 0;
      }

      if (c.y > H + 200 || c.x < -300 || c.x > window.innerWidth + 300) {
        c.el.remove();
        chunks.splice(i, 1);
        continue;
      }

      c.el.style.left = c.x + 'px';
      c.el.style.top = c.y + 'px';
      c.el.style.transform = `rotate(${c.rot}deg)`;
    }

    rafId = requestAnimationFrame(tick);
  }

  function enable() {
    if (active) return;
    active = true;
    styleEl = document.createElement('style');
    styleEl.textContent = `
      .dp-chunk {
        position: fixed !important;
        margin: 0 !important;
        pointer-events: none !important;
        transition: none !important;
        z-index: 2147483000 !important;
        overflow: hidden !important;
      }
    `;
    document.head.appendChild(styleEl);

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

    document.querySelectorAll('[data-dp-orig-hidden]').forEach(el => {
      el.style.visibility = '';
      delete el.dataset.dpOrigHidden;
    });
    document.querySelectorAll('.dp-chunk').forEach(n => n.remove());
    chunks.length = 0;

    if (styleEl) { styleEl.remove(); styleEl = null; }
  }

  function toggle() { active ? disable() : enable(); }

  const btn = document.createElement('button');
  btn.id = 'dp-toggle-btn';
  btn.textContent = '💥 Eater v6.1';
  Object.assign(btn.style, {
    position: 'fixed', right: '16px', bottom: '16px', zIndex: 2147483647,
    padding: '8px 12px', background: '#111', color: '#ff0',
    border: '1px solid #ff0', borderRadius: '8px',
    fontFamily: 'monospace', fontSize: '12px', cursor: 'pointer', opacity: '0.85'
  });
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggle();
  });
  document.body.appendChild(btn);

  window.addEventListener('keydown', (e) => {
    if (e.altKey && e.key.toLowerCase() === 'e') toggle();
  });
})();
