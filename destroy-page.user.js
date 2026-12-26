// ==UserScript==
// @name         Destroy Page — Physics Sandbox v4.0
// @namespace    local.destroy.physics
// @version      4.0
// @description  Cursor launches page elements as physics bodies (Matter.js). Toggle Alt+E.
// @match        *://*/*
// @require      https://cdnjs.cloudflare.com/ajax/libs/matter-js/0.19.0/matter.min.js
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  const CONFIG = window.DP_CONFIG || {
    brushRadius: 120,        // радиус воздействия курсора
    brushForce: 0.08,        // сила отбрасывания
    explosionRadius: 300,    // радиус взрыва по клику
    explosionForce: 0.25,
    gravity: 1.2,
    maxElements: 300         // максимум тел (защита от тормозов)
  };

  const SKIP = new Set(['HTML','BODY','SCRIPT','STYLE','HEAD','META','LINK','VIDEO','AUDIO','IFRAME','INPUT','TEXTAREA','SELECT','CANVAS']);
  const bodies = [];         // { el, body, w, h, origRect }
  let active = false;
  let engine = null, runner = null;
  let overlay = null, overlayCtx = null;
  let mouse = { x: -9999, y: -9999 };
  let rafId = null;
  let styleEl = null;

  function ensureMatter() {
    if (window.Matter) return true;
    return false;
  }

  // Собираем элементы страницы и превращаем в физические тела
  function collectElements() {
    const all = document.querySelectorAll('img, button, a, h1, h2, h3, p, li, .card, article, div');
    const chosen = [];
    for (const el of all) {
      if (chosen.length >= CONFIG.maxElements) break;
      if (!el || SKIP.has(el.tagName)) continue;
      if (el.dataset.dpBody) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 8 || r.height < 8) continue;
      if (r.width * r.height > window.innerWidth * window.innerHeight * 0.4) continue;
      // Только видимые
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
      // Только в пределах вьюпорта
      if (r.bottom < 0 || r.top > window.innerHeight) continue;
      chosen.push({ el, rect: r });
    }
    return chosen;
  }

  function makeBodies() {
    const M = window.Matter;
    const list = collectElements();
    for (const { el, rect } of list) {
      el.dataset.dpBody = '1';
      el.classList.add('dp-phys');
      Object.assign(el.style, {
        position: 'fixed',
        left: rect.left + 'px',
        top: rect.top + 'px',
        width: rect.width + 'px',
        height: rect.height + 'px',
        margin: '0',
        zIndex: '2147483000',
        pointerEvents: 'none',
        transition: 'none',
        willChange: 'transform'
      });
      const body = M.Bodies.rectangle(
        rect.left + rect.width / 2,
        rect.top + rect.height / 2,
        rect.width,
        rect.height,
        {
          restitution: 0.3,
          friction: 0.5,
          density: 0.001
        }
      );
      M.Composite.add(engine.world, body);
      bodies.push({
        el, body,
        w: rect.width, h: rect.height
      });
    }
  }

  function syncBodies() {
    for (const b of bodies) {
      const { x, y } = b.body.position;
      const angle = b.body.angle;
      b.el.style.left = (x - b.w / 2) + 'px';
      b.el.style.top = (y - b.h / 2) + 'px';
      b.el.style.transform = `rotate(${angle}rad)`;
    }
  }

  // Импульс от курсора
  function brushAt(x, y) {
    const M = window.Matter;
    for (const b of bodies) {
      const dx = b.body.position.x - x;
      const dy = b.body.position.y - y;
      const dist = Math.hypot(dx, dy);
      if (dist < CONFIG.brushRadius && dist > 1) {
        const f = (1 - dist / CONFIG.brushRadius) * CONFIG.brushForce;
        M.Body.applyForce(b.body, b.body.position, {
          x: (dx / dist) * f,
          y: (dy / dist) * f - f * 0.5
        });
      }
    }
  }

  // Взрыв по клику
  function explode(x, y) {
    const M = window.Matter;
    for (const b of bodies) {
      const dx = b.body.position.x - x;
      const dy = b.body.position.y - y;
      const dist = Math.hypot(dx, dy);
      if (dist < CONFIG.explosionRadius && dist > 1) {
        const f = (1 - dist / CONFIG.explosionRadius) * CONFIG.explosionForce;
        M.Body.applyForce(b.body, b.body.position, {
          x: (dx / dist) * f,
          y: (dy / dist) * f - f * 0.8
        });
      }
    }
    spawnShock(x, y);
  }

  // Визуальная ударная волна
  function spawnShock(x, y) {
    if (!overlayCtx) return;
    const r = 10;
    const start = performance.now();
    function draw(now) {
      const t = Math.min(1, (now - start) / 400);
      const rad = r + t * CONFIG.explosionRadius;
      overlayCtx.clearRect(0, 0, overlay.width, overlay.height);
      overlayCtx.beginPath();
      overlayCtx.arc(x, y, rad, 0, Math.PI * 2);
      overlayCtx.strokeStyle = `rgba(255,80,0,${1 - t})`;
      overlayCtx.lineWidth = 6 * (1 - t);
      overlayCtx.stroke();
      if (t < 1) requestAnimationFrame(draw);
      else overlayCtx.clearRect(0, 0, overlay.width, overlay.height);
    }
    requestAnimationFrame(draw);
  }

  // ===== Включение / выключение =====
  function enable() {
    if (active) return;
    if (!ensureMatter()) {
      alert('Matter.js не загрузился. Проверь интернет или @require.');
      return;
    }
    active = true;

    styleEl = document.createElement('style');
    styleEl.textContent = `
      .dp-phys {
        position: fixed !important;
        margin: 0 !important;
        pointer-events: none !important;
        z-index: 2147483000 !important;
      }
    `;
    document.head.appendChild(styleEl);

    const M = window.Matter;
    engine = M.Engine.create();
    engine.gravity.y = CONFIG.gravity;

    // Невидимые стены — пол и края экрана
    const walls = [
      M.Bodies.rectangle(window.innerWidth / 2, window.innerHeight + 50, window.innerWidth, 100, { isStatic: true }),
      M.Bodies.rectangle(-50, window.innerHeight / 2, 100, window.innerHeight, { isStatic: true }),
      M.Bodies.rectangle(window.innerWidth + 50, window.innerHeight / 2, 100, window.innerHeight, { isStatic: true })
    ];
    M.Composite.add(engine.world, walls);

    makeBodies();

    // Оверлей для ударной волны
    overlay = document.createElement('canvas');
    overlay.width = window.innerWidth;
    overlay.height = window.innerHeight;
    Object.assign(overlay.style, {
      position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: 2147483647
    });
    document.body.appendChild(overlay);
    overlayCtx = overlay.getContext('2d');

    window.addEventListener('mousemove', onMove, { passive: true });
    window.addEventListener('click', onClick, true);
    rafId = requestAnimationFrame(loop);
  }

  function disable() {
    if (!active) return;
    active = false;
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('click', onClick, true);
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;

    // Возвращаем элементы на место
    for (const b of bodies) {
      b.el.style.position = '';
      b.el.style.left = '';
      b.el.style.top = '';
      b.el.style.width = '';
      b.el.style.height = '';
      b.el.style.transform = '';
      b.el.classList.remove('dp-phys');
      delete b.el.dataset.dpBody;
    }
    bodies.length = 0;

    if (engine) {
      window.Matter.Composite.clear(engine.world, false);
      window.Matter.Engine.clear(engine);
      engine = null;
    }
    if (overlay) { overlay.remove(); overlay = null; overlayCtx = null; }
    if (styleEl) { styleEl.remove(); styleEl = null; }
  }

  function toggle() { active ? disable() : enable(); }

  // ===== Слушатели =====
  function onMove(e) {
    if (!active) return;
    mouse.x = e.clientX; mouse.y = e.clientY;
    brushAt(e.clientX, e.clientY);
  }

  function onClick(e) {
    if (!active) return;
    explode(e.clientX, e.clientY);
  }

  // ===== Главный цикл =====
  let lastTime = performance.now();
  function loop(now) {
    if (!active) return;
    const dt = Math.min(33, now - lastTime);
    lastTime = now;
    window.Matter.Engine.update(engine, dt);
    syncBodies();
    rafId = requestAnimationFrame(loop);
  }

  // ===== UI =====
  const btn = document.createElement('button');
  btn.textContent = '💥 Physics v4.0';
  Object.assign(btn.style, {
    position: 'fixed', right: '16px', bottom: '16px', zIndex: 2147483647,
    padding: '8px 12px', background: '#111', color: '#f55',
    border: '1px solid #f55', borderRadius: '8px',
    fontFamily: 'monospace', fontSize: '12px', cursor: 'pointer', opacity: '0.8'
  });
  btn.addEventListener('click', toggle);
  document.body.appendChild(btn);

  window.addEventListener('keydown', (e) => {
    if (e.altKey && e.key.toLowerCase() === 'e') toggle();
  });
})();
