// ==UserScript==
// @name         Destroy Page — Canvas Physics v5.0
// @namespace    local.destroy.physics
// @version      5.0
// @description  Cursor destroys page snapshot with pure-JS physics. Toggle Alt+E.
// @match        *://*/*
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  const CONFIG = window.DP_CONFIG || {
    gravity: 1800,        // ускорение свободного падения (px/s^2)
    restitution: 0.45,    // отскок
    friction: 0.985,      // затухание скорости
    brushRadius: 80,      // радиус влияния курсора
    brushForce: 450,      // сила толчка курсора
    explosionRadius: 260, // радиус взрыва
    explosionForce: 1800, // сила взрыва
    cellSize: 32          // размер сетки дробления
  };

  let active = false;
  let rafId = null;
  let canvas = null, ctx = null;
  let offCanvas = null; // снимок страницы
  let particles = [];   // физические куски
  let snapshotReady = false;
  let bgColor = '#0d0c0b';
  let lastTime = 0;
  let mouse = { x: 0, y: 0, active: false };

  // ===== Снимок страницы =====
  // Пытаемся отрисовать страницу в SVG foreignObject — надёжный трюк без html2canvas
  function takeSnapshot() {
    return new Promise((resolve) => {
      const w = window.innerWidth;
      const h = window.innerHeight;

      // Скрываем нашу кнопку на время снимка
      const btn = document.getElementById('dp-toggle-btn');
      if (btn) btn.style.display = 'none';

      // Клонируем весь body (кроме скриптов и нашего canvas)
      const clone = document.body.cloneNode(true);
      clone.querySelectorAll('script, #dp-canvas, #dp-toggle-btn').forEach(n => n.remove());
      
      // Вычисляем стили для инлайн-рендера (упрощённо)
      const html = new XMLSerializer().serializeToString(clone);
      const styleTags = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'))
        .map(n => n.outerHTML).join('');

      const svgData = `
        <svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
          <foreignObject width="100%" height="100%">
            <div xmlns="http://www.w3.org/1999/xhtml" style="width:${w}px;height:${h}px;overflow:hidden;background:${bgColor}">
              ${styleTags}
              ${html}
            </div>
          </foreignObject>
        </svg>`;

      const img = new Image();
      const svgBlob = new Blob([svgData], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(svgBlob);

      img.onload = () => {
        offCanvas = document.createElement('canvas');
        offCanvas.width = w;
        offCanvas.height = h;
        const offCtx = offCanvas.getContext('2d');
        offCtx.fillStyle = bgColor;
        offCtx.fillRect(0, 0, w, h);
        offCtx.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        if (btn) btn.style.display = '';
        snapshotReady = true;
        resolve();
      };
      img.onerror = () => {
        // Fallback: просто заливаем фоном (если foreignObject не сработал)
        offCanvas = document.createElement('canvas');
        offCanvas.width = w;
        offCanvas.height = h;
        const offCtx = offCanvas.getContext('2d');
        offCtx.fillStyle = bgColor;
        offCtx.fillRect(0, 0, w, h);
        URL.revokeObjectURL(url);
        if (btn) btn.style.display = '';
        snapshotReady = true;
        resolve();
      };
      img.src = url;
    });
  }

  // ===== Создание физических кусков из снимка =====
  function buildGridFromSnapshot() {
    particles = [];
    if (!offCanvas) return;
    const w = offCanvas.width, h = offCanvas.height;
    const cs = CONFIG.cellSize;
    const offCtx = offCanvas.getContext('2d');

    for (let y = 0; y < h; y += cs) {
      for (let x = 0; x < w; x += cs) {
        const cw = Math.min(cs, w - x);
        const ch = Math.min(cs, h - y);

        // Берём кусок пикселей из снимка
        const piece = document.createElement('canvas');
        piece.width = cw;
        piece.height = ch;
        const pctx = piece.getContext('2d');
        pctx.drawImage(offCanvas, x, y, cw, ch, 0, 0, cw, ch);

        // Пропускаем пустые однотонные куски (оптимизация)
        const data = pctx.getImageData(0, 0, cw, ch).data;
        let nonBg = false;
        for (let i = 0; i < data.length; i += 16) {
          // Сравниваем с фоном (грубо)
          if (Math.abs(data[i] - 13) > 15 || Math.abs(data[i+1] - 12) > 15 || Math.abs(data[i+2] - 11) > 15) {
            nonBg = true; break;
          }
        }
        // Всё равно добавляем (чтобы было что разрушать), но помечаем
        particles.push({
          canvas: piece,
          x: x + cw / 2,
          y: y + ch / 2,
          w: cw, h: ch,
          vx: 0, vy: 0,
          rot: 0, vr: 0,
          mass: 1,
          asleep: true // спит, пока курсор не тронет
        });
      }
    }
  }

  // ===== Физика =====
  function step(dt) {
    const w = canvas.width, h = canvas.height;
    const g = CONFIG.gravity;
    const floorY = h - 10;

    for (const p of particles) {
      if (p.asleep) continue;

      p.vy += g * dt;
      p.vx *= CONFIG.friction;
      p.vy *= CONFIG.friction;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      p.vr *= 0.99;

      // Пол
      const halfH = p.h / 2;
      if (p.y + halfH > floorY) {
        p.y = floorY - halfH;
        p.vy *= -CONFIG.restitution;
        p.vx *= 0.8;
        p.vr *= 0.7;
        if (Math.abs(p.vy) < 20) p.vy = 0;
      }
      // Стены
      const halfW = p.w / 2;
      if (p.x - halfW < 0) { p.x = halfW; p.vx *= -CONFIG.restitution; }
      if (p.x + halfW > w) { p.x = w - halfW; p.vx *= -CONFIG.restitution; }
    }
  }

  // ===== Курсор-толкатель =====
  function brushAt(mx, my) {
    const R = CONFIG.brushRadius;
    for (const p of particles) {
      const dx = p.x - mx;
      const dy = p.y - my;
      const d = Math.hypot(dx, dy);
      if (d < R && d > 0.1) {
        const force = (1 - d / R) * CONFIG.brushForce;
        p.vx += (dx / d) * force;
        p.vy += (dy / d) * force - force * 0.3;
        p.vr += (Math.random() - 0.5) * 10;
        p.asleep = false;
      }
    }
  }

  // ===== Взрыв =====
  function explode(mx, my) {
    const R = CONFIG.explosionRadius;
    for (const p of particles) {
      const dx = p.x - mx;
      const dy = p.y - my;
      const d = Math.hypot(dx, dy);
      if (d < R && d > 0.1) {
        const force = (1 - d / R) * CONFIG.explosionForce;
        p.vx += (dx / d) * force;
        p.vy += (dy / d) * force - force * 0.5;
        p.vr += (Math.random() - 0.5) * 40;
        p.asleep = false;
      }
    }
  }

  // ===== Отрисовка =====
  function render() {
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (const p of particles) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.drawImage(p.canvas, -p.w / 2, -p.h / 2);
      ctx.restore();
    }
  }

  // ===== Главный цикл =====
  function loop(now) {
    if (!active) return;
    const dt = Math.min(0.033, (now - lastTime) / 1000);
    lastTime = now;

    if (mouse.active) brushAt(mouse.x, mouse.y);
    step(dt);
    render();
    rafId = requestAnimationFrame(loop);
  }

  // ===== События =====
  function onMove(e) {
    mouse.x = e.clientX; mouse.y = e.clientY; mouse.active = true;
  }
  function onLeave() { mouse.active = false; }
  function onClick(e) {
    if (!active) return;
    explode(e.clientX, e.clientY);
  }

  // ===== Включение =====
  async function enable() {
    if (active) return;

    // Создаём canvas поверх всего
    canvas = document.createElement('canvas');
    canvas.id = 'dp-canvas';
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    Object.assign(canvas.style, {
      position: 'fixed', inset: '0', zIndex: 2147483646,
      pointerEvents: 'none'
    });
    document.body.appendChild(canvas);
    ctx = canvas.getContext('2d');

    // Скрываем оригинальную страницу визуально (через снимок)
    document.body.style.visibility = 'hidden';
    canvas.style.visibility = 'visible';

    await takeSnapshot();
    buildGridFromSnapshot();

    active = true;
    lastTime = performance.now();

    window.addEventListener('mousemove', onMove, { passive: true });
    window.addEventListener('mouseleave', onLeave);
    window.addEventListener('click', onClick, true);
    rafId = requestAnimationFrame(loop);
  }

  // ===== Выключение =====
  function disable() {
    if (!active) return;
    active = false;
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('mouseleave', onLeave);
    window.removeEventListener('click', onClick, true);
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;
    if (canvas) { canvas.remove(); canvas = null; ctx = null; }
    document.body.style.visibility = '';
    particles = [];
    offCanvas = null;
    snapshotReady = false;
  }

  function toggle() { active ? disable() : enable(); }

  // ===== UI кнопка =====
  const btn = document.createElement('button');
  btn.id = 'dp-toggle-btn';
  btn.textContent = '💥 Physics v5.0';
  Object.assign(btn.style, {
    position: 'fixed', right: '16px', bottom: '16px', zIndex: 2147483647,
    padding: '8px 12px', background: '#111', color: '#f55',
    border: '1px solid #f55', borderRadius: '8px',
    fontFamily: 'monospace', fontSize: '12px', cursor: 'pointer', opacity: '0.85'
  });
  btn.addEventListener('click', toggle);
  document.body.appendChild(btn);

  window.addEventListener('keydown', (e) => {
    if (e.altKey && e.key.toLowerCase() === 'e') toggle();
  });
})();
