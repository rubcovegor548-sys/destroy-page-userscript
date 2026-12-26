// ==UserScript==
// @name         Destroy Page — Chunk Eater v6.0
// @namespace    local.destroy.chunks
// @version      6.0
// @description  Cursor tears page into flying chunks. No hiding of page, no external libs. Toggle Alt+E.
// @match        *://*/*
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  const CONFIG = window.DP_CONFIG || {
    biteRadius: 70,         // радиус откуса
    chunksPerBite: 3,       // кусков за один укус
    gravity: 0.8,           // гравитация
    friction: 0.99,         // трение
    restitution: 0.4,       // отскок
    maxAreaRatio: 0.45      // не жрать элемент больше 45% экрана
  };

  const SKIP = new Set(['HTML','BODY','SCRIPT','STYLE','HEAD','META','LINK','VIDEO','AUDIO','IFRAME','INPUT','TEXTAREA','SELECT','CANVAS']);
  const chunks = [];
  const detached = new WeakSet();
  let active = false;
  let rafId = null;
  let styleEl = null;
  let lastX = 0, lastY = 0, moved = 0;

  // ---------- Рваный clip-path ----------
  function raggedPolygon() {
    const pts = [];
    const n = 8 + Math.floor(Math.random() * 6);
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2;
      const r = 35 + Math.random() * 18; // от центра
      const x = 50 + Math.cos(ang) * r;
      const y = 50 + Math.sin(ang) * r;
      pts.push(`${x.toFixed(1)}% ${y.toFixed(1)}%`);
    }
    return `polygon(${pts.join(',')})`;
  }

  // ---------- Отрыв куска ----------
  function detachChunk(el, mouseX, mouseY, power) {
    if (!el || SKIP.has(el.tagName)) return;
    if (detached.has(el)) return;
    if (el.dataset.dpChunk) return;

    const rect = el.getBoundingClientRect();
    if (rect.width < 6 || rect.height < 6) return;
    if (rect.width * rect.height > window.innerWidth * window.innerHeight * CONFIG.maxAreaRatio) return;

    // Клонируем кусок
    const clone = el.cloneNode(true);
    clone.querySelectorAll('script,style').forEach(n => n.remove());
    clone.dataset.dpChunk = '1';
    clone.classList.add('dp-chunk');

    const poly = raggedPolygon();
    Object.assign(clone.style, {
      position: 'fixed',
      left: rect.left + 'px',
      top: rect.top + 'px',
      width: rect.width + 'px',
      height: rect.height + 'px',
      margin: '0',
      pointerEvents: 'none',
      zIndex: '2147483000',
      transform: 'translate(0,0) rotate(0deg)',
      clipPath: poly,
      webkitClipPath: poly,
      willChange: 'transform'
    });

    document.body.appendChild(clone);

    // Скрываем оригинал (НЕ удаляем)
    if (!el.dataset.dpOrigHidden) {
      el.dataset.dpOrigHidden = '1';
      el.dataset.dpOrigVis = el.style.visibility;
      el.style.visibility = 'hidden';
      detached.add(el);
    }

    // Импульс от мыши
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = cx - mouseX;
    const dy = cy - mouseY;
    const dist = Math.max(1, Math.hypot(dx, dy));

    chunks.push({
      el: clone,
      x: rect.left, y: rect.top,
      vx: (dx / dist) * (4 + Math.random() * 4) * power,
      vy: (dy / dist) * (4 + Math.random() * 4) * power - 2,
      rot: 0,
      vr: (Math.random() - 0.5) * 12 * power,
      w: rect.width, h: rect.height
    });
  }

  // ---------- Поиск элемента под курсором ----------
  function findTarget(x, y) {
    let el = document.elementFromPoint(x, y);
    while (el && (SKIP.has(el.tagName) || el.classList.contains('dp-chunk'))) {
      el = el.parentElement;
    }
    if (!el || el === document.body || el === document.documentElement) return null;
    return el;
  }

  // ---------- Движение мыши ----------
  function onMove(e) {
    if (!active) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    moved += Math.hypot(dx, dy);
    lastX = e.clientX; lastY = e.clientY;

    if (moved < 10) return; // порог, чтобы не спамить
    moved = 0;

    const target = findTarget(e.clientX, e.clientY);
    if (!target) return;

    const speed = Math.hypot(dx, dy);
    const power = Math.min(2.5, 0.6 + speed / 30);

    for (let i = 0; i < CONFIG.chunksPerBite; i++) {
      detachChunk(target, e.clientX, e.clientY, power);
      break; // один и тот же элемент — один раз; если нужен разлёт по нескольким, увеличь
    }
  }

  // ---------- Клик — взрыв ----------
  function onClick(e) {
    if (!active) return;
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

  // ---------- Физика ----------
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

      // Пол
      if (c.y + c.h > H) {
        c.y = H - c.h;
        c.vy *= -CONFIG.restitution;
        c.vx *= 0.8;
        c.vr *= 0.7;
        if (Math.abs(c.vy) < 1) c.vy = 0;
      }

      // Улетел за экран — удаляем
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

  // ---------- Вкл/выкл ----------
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

    // Возвращаем скрытые оригиналы
    document.querySelectorAll('[data-dp-orig-hidden]').forEach(el => {
      el.style.visibility = el.dataset.dpOrigVis || '';
      delete el.dataset.dpOrigHidden;
      delete el.dataset.dpOrigVis;
    });

    // Удаляем куски
    document.querySelectorAll('.dp-chunk').forEach(n => n.remove());
    chunks.length = 0;

    if (styleEl) { styleEl.remove(); styleEl = null; }
  }

  function toggle() { active ? disable() : enable(); }

  // ---------- UI ----------
  const btn = document.createElement('button');
  btn.textContent = '💥 Eater v6.0';
  Object.assign(btn.style, {
    position: 'fixed', right: '16px', bottom: '16px', zIndex: 2147483647,
    padding: '8px 12px', background: '#111', color: '#ff0',
    border: '1px solid #ff0', borderRadius: '8px',
    fontFamily: 'monospace', fontSize: '12px', cursor: 'pointer', opacity: '0.85'
  });
  btn.addEventListener('click', toggle);
  document.body.appendChild(btn);

  window.addEventListener('keydown', (e) => {
    if (e.altKey && e.key.toLowerCase() === 'e') toggle();
  });
})();
