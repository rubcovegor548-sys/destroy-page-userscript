// ==UserScript==
// @name         Destroy Page — Eater v3.0 (real chunks)
// @namespace    local.destroy.eater
// @version      3.0
// @description  Cursor physically eats the page: elements removed, chunks fly away. Toggle Alt+E.
// @match        *://*/*
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  const CONFIG = window.DP_CONFIG || {
    brushSize: 60,          // радиус «укуса» в px
    biteEvery: 14,          // каждые N px движения — кусок
    chunksPerBite: 7,       // кусков на один укус
    maxAreaRatio: 0.5       // не жрать элементы больше 50% экрана
  };

  const SKIP = new Set(['HTML','BODY','SCRIPT','STYLE','HEAD','META','LINK','VIDEO','AUDIO','IFRAME','INPUT','TEXTAREA','SELECT','CANVAS']);
  const chunks = [];
  let active = false;
  let lastX = 0, lastY = 0, moved = 0;
  let rafId = null;
  let styleEl = null;

  // ===== Создание рваного куска =====
  function createChunk(el, x, y, w, h) {
    const c = el.cloneNode(true);
    // Убираем вложенные интерактивные элементы, чтобы не тормозило
    c.querySelectorAll('script, style').forEach(n => n.remove());
    c.classList.add('dp-chunk');

    // Случайный рваный clip-path (полигон)
    const pts = [];
    const steps = 6 + Math.floor(Math.random() * 4);
    for (let i = 0; i < steps; i++) {
      const ang = (i / steps) * Math.PI * 2;
      const r = 35 + Math.random() * 20; // проценты
      const px = 50 + Math.cos(ang) * r;
      const py = 50 + Math.sin(ang) * r;
      pts.push(`${px.toFixed(1)}% ${py.toFixed(1)}%`);
    }
    const polygon = `polygon(${pts.join(',')})`;

    Object.assign(c.style, {
      position: 'fixed',
      left: x + 'px',
      top: y + 'px',
      width: w + 'px',
      height: h + 'px',
      margin: '0',
      pointerEvents: 'none',
      zIndex: '2147483000',
      transform: 'translate(0,0) rotate(0deg)',
      clipPath: polygon,
      webkitClipPath: polygon,
      willChange: 'transform'
    });

    document.body.appendChild(c);

    const cx = x + w / 2;
    const cy = y + h / 2;
    const dx = cx - lastX;
    const dy = cy - lastY;
    const dist = Math.max(1, Math.hypot(dx, dy));
    const force = Math.min(3, 1 + (CONFIG.brushSize / 40));

    chunks.push({
      el: c,
      x, y,
      vx: (dx / dist) * (3 + Math.random() * 4) * force,
      vy: (dy / dist) * (3 + Math.random() * 4) * force - 2,
      rot: 0,
      vr: (Math.random() - 0.5) * 12,
      w, h,
      life: 1
    });
  }

  // ===== Пожирание элемента =====
  function eatElement(el, mouseX, mouseY) {
    if (!el || SKIP.has(el.tagName)) return;
    if (el.classList.contains('dp-chunk')) return;

    const rect = el.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 4) return;
    if (rect.width * rect.height > window.innerWidth * window.innerHeight * CONFIG.maxAreaRatio) return;

    // Разбиваем прямоугольник элемента на куски вокруг курсора
    const n = CONFIG.chunksPerBite;
    for (let i = 0; i < n; i++) {
      // Берем случайный кусок вокруг курсора в пределах элемента
      const cw = Math.max(10, rect.width * (0.15 + Math.random() * 0.25));
      const ch = Math.max(10, rect.height * (0.15 + Math.random() * 0.25));
      const cx = Math.max(rect.left, Math.min(mouseX + (Math.random() - 0.5) * CONFIG.brushSize * 1.5, rect.right - cw));
      const cy = Math.max(rect.top, Math.min(mouseY + (Math.random() - 0.5) * CONFIG.brushSize * 1.5, rect.bottom - ch));
      createChunk(el, cx, cy, cw, ch);
    }

    // Удаляем сам элемент из DOM (реально «съедено»)
    if (el.parentNode) el.parentNode.removeChild(el);
  }

  // ===== Движение мыши =====
  function onMove(e) {
    if (!active) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    moved += Math.hypot(dx, dy);
    lastX = e.clientX; lastY = e.clientY;

    if (moved < CONFIG.biteEvery) return;
    moved = 0;

    // Ищем элемент под курсором (самый глубокий, не наш)
    let el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el) return;
    // Поднимаемся вверх, если попали в служебный тег
    while (el && (SKIP.has(el.tagName) || el.classList.contains('dp-chunk'))) {
      el = el.parentElement;
    }
    if (!el || el === document.body || el === document.documentElement) return;

    eatElement(el, e.clientX, e.clientY);
  }

  // ===== Анимация кусков =====
  function tick() {
    if (!active) return;
    for (let i = chunks.length - 1; i >= 0; i--) {
      const c = chunks[i];
      c.vy += 0.7; // гравитация
      c.vx *= 0.99;
      c.x += c.vx;
      c.y += c.vy;
      c.rot += c.vr;
      c.life -= 0.004;

      c.el.style.left = c.x + 'px';
      c.el.style.top = c.y + 'px';
      c.el.style.transform = `rotate(${c.rot}deg)`;
      c.el.style.opacity = Math.max(0, c.life);

      if (c.life <= 0 || c.y > window.innerHeight + 200) {
        c.el.remove();
        chunks.splice(i, 1);
      }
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
      }
    `;
    document.head.appendChild(styleEl);

    document.addEventListener('mousemove', onMove, { passive: true });
    rafId = requestAnimationFrame(tick);
  }

  function disable() {
    if (!active) return;
    active = false;
    document.removeEventListener('mousemove', onMove);
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;

    // Удаляем оставшиеся куски
    chunks.forEach(c => c.el.remove());
    chunks.length = 0;

    if (styleEl) { styleEl.remove(); styleEl = null; }
  }

  function toggle() { active ? disable() : enable(); }

  // ===== UI =====
  const btn = document.createElement('button');
  btn.textContent = '🍽️ Eater v3.0';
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
