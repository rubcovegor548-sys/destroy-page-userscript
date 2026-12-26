// ==UserScript==
// @name         Destroy Page — Eater (local visual only) v2.2
// @namespace    local.destroy.eater
// @version      2.2
// @description  Cursor eats through the page visually (ragged holes + crumbs). Toggle Alt+E.
// @match        *://*/*
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  const CONFIG = window.DP_CONFIG || {
    brushSize: 70,        // радиус «укуса» в px
    biteEvery: 12,        // рисовать укус каждые N px движения
    crumbsPerBite: 6,     // частиц на укус
    maxMasks: 400         // максимум активных масок (защита от тормозов)
  };

  let active = false;
  let overlay = null, overlayCtx = null;
  let lastX = 0, lastY = 0, moved = 0;
  let rafId = null;
  const bitten = new WeakSet();

  // Слой-маска для элемента
  function ensureMask(el) {
    if (bitten.has(el)) return el._dpMask;
    if (!el._dpMask) {
      const maskId = 'dpm-' + Math.random().toString(36).slice(2);
      const svgNS = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(svgNS, 'svg');
      svg.setAttribute('width', '0');
      svg.setAttribute('height', '0');
      svg.style.position = 'absolute';
      const mask = document.createElementNS(svgNS, 'mask');
      mask.setAttribute('id', maskId);
      // Белый фон = видимая область, чёрные дырки = съедено
      const bg = document.createElementNS(svgNS, 'rect');
      bg.setAttribute('width', '100%');
      bg.setAttribute('height', '100%');
      bg.setAttribute('fill', 'white');
      mask.appendChild(bg);
      svg.appendChild(mask);
      document.body.appendChild(svg);

      el._dpMaskSvg = svg;
      el._dpMaskId = maskId;
      el._dpMask = mask;
      el._dpMaskRect = bg;

      // Применяем маску
      el.style.webkitMaskImage = `url(#${maskId})`;
      el.style.maskImage = `url(#${maskId})`;
      el.style.webkitMaskRepeat = 'no-repeat';
      el.style.maskRepeat = 'no-repeat';
      el.style.webkitMaskSize = '100% 100%';
      el.style.maskSize = '100% 100%';
      el.style.webkitMaskMode = 'luminance';
      el.style.maskMode = 'luminance';
    }
    bitten.add(el);
    return el._dpMask;
  }

  // Рисуем рваный укус в маске элемента (в относительных координатах)
  function biteElement(el, relX, relY, radius) {
    const mask = ensureMask(el);
    if (!mask) return;
    const svgNS = 'http://www.w3.org/2000/svg';

    // Основная дырка
    const main = document.createElementNS(svgNS, 'circle');
    main.setAttribute('cx', relX);
    main.setAttribute('cy', relY);
    main.setAttribute('r', radius * (0.85 + Math.random() * 0.3));
    main.setAttribute('fill', 'black');
    mask.appendChild(main);

    // Рваные «брызги» вокруг
    const splashes = 6 + Math.floor(Math.random() * 6);
    for (let i = 0; i < splashes; i++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = radius * (0.6 + Math.random() * 0.9);
      const r = radius * (0.12 + Math.random() * 0.25);
      const c = document.createElementNS(svgNS, 'circle');
      c.setAttribute('cx', relX + Math.cos(ang) * dist);
      c.setAttribute('cy', relY + Math.sin(ang) * dist);
      c.setAttribute('r', r);
      c.setAttribute('fill', 'black');
      mask.appendChild(c);
    }

    // Если в маске слишком много узлов — чистим старые (защита от тормозов)
    if (mask.childNodes.length > CONFIG.maxMasks) {
      // оставляем только bg + последние ~200
      while (mask.childNodes.length > 200) {
        mask.removeChild(mask.childNodes[1]);
      }
    }
  }

  // Оверлей для искр/крошек
  function ensureOverlay() {
    if (overlay) return;
    overlay = document.createElement('canvas');
    overlay.width = window.innerWidth;
    overlay.height = window.innerHeight;
    Object.assign(overlay.style, {
      position: 'fixed', inset: '0', pointerEvents: 'none',
      zIndex: 2147483647
    });
    document.body.appendChild(overlay);
    overlayCtx = overlay.getContext('2d');
    window.addEventListener('resize', () => {
      if (!overlay) return;
      overlay.width = window.innerWidth;
      overlay.height = window.innerHeight;
    });
  }

  // Частицы-крошки
  const crumbs = [];
  function spawnCrumbs(x, y) {
    ensureOverlay();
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
    if (!overlayCtx) return;
    overlayCtx.clearRect(0, 0, overlay.width, overlay.height);
    for (let i = crumbs.length - 1; i >= 0; i--) {
      const c = crumbs[i];
      c.x += c.vx;
      c.y += c.vy;
      c.vy += 0.15;
      c.life -= 0.02;
      if (c.life <= 0) { crumbs.splice(i, 1); continue; }
      overlayCtx.globalAlpha = c.life;
      overlayCtx.fillStyle = `hsl(${c.hue}, 90%, 60%)`;
      overlayCtx.fillRect(c.x, c.y, c.size, c.size);
    }
    overlayCtx.globalAlpha = 1;
  }

  // Обработка движения мыши
  function onMove(e) {
    if (!active) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    moved += Math.hypot(dx, dy);
    lastX = e.clientX; lastY = e.clientY;

    if (moved < CONFIG.biteEvery) return;
    moved = 0;

    // Берём элемент прямо под курсором
    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el || el === document.body || el === document.documentElement) return;
    if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return;
    if (el === overlay) return;

    const rect = el.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 4) return;

    const relX = e.clientX - rect.left;
    const relY = e.clientY - rect.top;

    biteElement(el, relX, relY, CONFIG.brushSize);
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
    ensureOverlay();
    document.addEventListener('mousemove', onMove, { passive: true });
    rafId = requestAnimationFrame(tick);
  }

  function disable() {
    if (!active) return;
    active = false;
    document.removeEventListener('mousemove', onMove);
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;

    // Убираем все маски и возвращаем элементы
    document.querySelectorAll('[id^="dpm-"]').forEach(svg => svg.remove());
    // Сбрасываем mask-image у всех, кому ставили
    document.querySelectorAll('*').forEach(el => {
      if (el.style && el.style.maskImage) {
        el.style.maskImage = '';
        el.style.webkitMaskImage = '';
      }
    });
    if (overlay) { overlay.remove(); overlay = null; overlayCtx = null; }
    crumbs.length = 0;
  }

  function toggle() { active ? disable() : enable(); }

  // Кнопка
  const btn = document.createElement('button');
  btn.textContent = '🍽️ Eater v2.2';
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
