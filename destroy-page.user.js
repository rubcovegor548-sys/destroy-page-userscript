// ==UserScript==
// @name         Destroy Page — Canvas Eater v2.3
// @namespace    local.destroy.eater
// @version      2.3
// @description  Cursor erases a film over the page (ragged holes + crumbs). Toggle Alt+E.
// @match        *://*/*
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  const CONFIG = window.DP_CONFIG || {
    filmColor: 'rgba(10,10,12,0.92)', // цвет плёнки, которую «съедаем»
    brushSize: 70,                    // радиус укуса
    biteEvery: 10,                    // рисовать укус каждые N px движения
    crumbsPerBite: 6
  };

  let active = false;
  let canvas = null, ctx = null;
  let crumbsCanvas = null, crumbsCtx = null;
  let lastX = 0, lastY = 0, moved = 0;
  let rafId = null;
  const crumbs = [];

  function ensureCanvases() {
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      Object.assign(canvas.style, {
        position: 'fixed', inset: '0', pointerEvents: 'none',
        zIndex: 2147483646
      });
      document.body.appendChild(canvas);
      ctx = canvas.getContext('2d');
      fillFilm();
    }
    if (!crumbsCanvas) {
      crumbsCanvas = document.createElement('canvas');
      crumbsCanvas.width = window.innerWidth;
      crumbsCanvas.height = window.innerHeight;
      Object.assign(crumbsCanvas.style, {
        position: 'fixed', inset: '0', pointerEvents: 'none',
        zIndex: 2147483647
      });
      document.body.appendChild(crumbsCanvas);
      crumbsCtx = crumbsCanvas.getContext('2d');
    }
  }

  function fillFilm() {
    if (!ctx) return;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = CONFIG.filmColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  // Стираем рваную дырку
  function eraseHole(x, y, radius) {
    if (!ctx) return;
    ctx.globalCompositeOperation = 'destination-out';

    // основная дырка
    ctx.beginPath();
    ctx.arc(x, y, radius * (0.85 + Math.random() * 0.3), 0, Math.PI * 2);
    ctx.fill();

    // рваные брызги
    const splashes = 6 + Math.floor(Math.random() * 6);
    for (let i = 0; i < splashes; i++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = radius * (0.6 + Math.random() * 0.9);
      const r = radius * (0.12 + Math.random() * 0.25);
      ctx.beginPath();
      ctx.arc(x + Math.cos(ang) * dist, y + Math.sin(ang) * dist, r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalCompositeOperation = 'source-over';
  }

  function spawnCrumbs(x, y) {
    const n = CONFIG.crumbsPerBite;
    for (let i = 0; i < n; i++) {
      crumbs.push({
        x, y,
        vx: (Math.random() - 0.5) * 4,
        vy: (Math.random() - 0.5) * 4 - 1,
        life: 1,
        size: 1 + Math.random() * 3,
        hue: Math.random() * 360
      });
    }
  }

  function drawCrumbs() {
    if (!crumbsCtx) return;
    crumbsCtx.clearRect(0, 0, crumbsCanvas.width, crumbsCanvas.height);
    for (let i = crumbs.length - 1; i >= 0; i--) {
      const c = crumbs[i];
      c.x += c.vx;
      c.y += c.vy;
      c.vy += 0.15;
      c.life -= 0.02;
      if (c.life <= 0) { crumbs.splice(i, 1); continue; }
      crumbsCtx.globalAlpha = c.life;
      crumbsCtx.fillStyle = `hsl(${c.hue}, 90%, 60%)`;
      crumbsCtx.fillRect(c.x, c.y, c.size, c.size);
    }
    crumbsCtx.globalAlpha = 1;
  }

  function onMove(e) {
    if (!active) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    moved += Math.hypot(dx, dy);
    lastX = e.clientX; lastY = e.clientY;

    if (moved < CONFIG.biteEvery) return;
    moved = 0;

    eraseHole(e.clientX, e.clientY, CONFIG.brushSize);
    spawnCrumbs(e.clientX, e.clientY);
  }

  function tick() {
    if (!active) return;
    drawCrumbs();
    rafId = requestAnimationFrame(tick);
  }

  function enable() {
    if (active) return;
    active = true;
    ensureCanvases();
    document.addEventListener('mousemove', onMove, { passive: true });
    rafId = requestAnimationFrame(tick);
  }

  function disable() {
    if (!active) return;
    active = false;
    document.removeEventListener('mousemove', onMove);
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;
    if (canvas) { canvas.remove(); canvas = null; ctx = null; }
    if (crumbsCanvas) { crumbsCanvas.remove(); crumbsCanvas = null; crumbsCtx = null; }
    crumbs.length = 0;
  }

  function toggle() { active ? disable() : enable(); }

  // Ресайз
  window.addEventListener('resize', () => {
    if (canvas) {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      fillFilm();
    }
    if (crumbsCanvas) {
      crumbsCanvas.width = window.innerWidth;
      crumbsCanvas.height = window.innerHeight;
    }
  });

  // Кнопка
  const btn = document.createElement('button');
  btn.textContent = '🍽️ Eater v2.3';
  Object.assign(btn.style, {
    position: 'fixed', right: '16px', bottom: '16px', zIndex: 2147483647,
    padding: '8px 12px', background: '#111', color: '#ff0',
    border: '1px solid #ff0', borderRadius: '8px',
    fontFamily: 'monospace', fontSize: '12px', cursor: 'pointer', opacity: '0.8'
  });
  btn.addEventListener('click', toggle);
  document.body.appendChild(btn);

  window.addEventListener('keydown', (e) => {
    if (e.altKey && e.key.toLowerCase() === 'e') toggle();
  });
})();
