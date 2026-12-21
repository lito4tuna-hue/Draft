// Partículas rojas que suben desde abajo y se desvanecen; de vez en cuando sube un escudo.
// Va en un <canvas> fijo detrás del contenido y no recibe toques. Se para con la pestaña oculta
// y no arranca si el móvil tiene activado «reducir movimiento».

export function startParticles({ crestSrc = 'rayo.png' } = {}) {
  try {
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  } catch { /* sin matchMedia */ }

  const canvas = document.createElement('canvas');
  canvas.className = 'fx';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.prepend(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  let W = 0, H = 0, dpr = 1;
  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  window.addEventListener('resize', resize);

  // Sprite de partícula con halo, dibujado una sola vez (más barato que shadowBlur en móvil).
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 64;
  const sc = sprite.getContext('2d');
  const g = sc.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255, 190, 170, 1)');
  g.addColorStop(0.18, 'rgba(255, 55, 45, 1)');
  g.addColorStop(0.45, 'rgba(220, 20, 30, .45)');
  g.addColorStop(1, 'rgba(200, 0, 20, 0)');
  sc.fillStyle = g;
  sc.fillRect(0, 0, 64, 64);

  const crest = new Image();
  let crestOk = false;
  crest.onload = () => { crestOk = crest.naturalWidth > 0; };
  crest.src = crestSrc;

  const rand = (a, b) => a + Math.random() * (b - a);
  const target = () => (W < 700 ? 42 : 70);
  const parts = [];
  const crests = [];
  let nextCrest = performance.now() + rand(3000, 6000);

  const spawn = (initial) => ({
    x: rand(0, W),
    y: initial ? rand(H * 0.3, H + 20) : H + rand(5, 40),
    r: rand(3, 8),              // radio del sprite (el núcleo visible es ~1/3)
    vy: rand(22, 70),           // px por segundo
    sway: rand(6, 22), freq: rand(0.4, 1.3), phase: rand(0, Math.PI * 2),
    a: rand(0.45, 0.95),
    t: 0,
  });
  for (let i = 0; i < target(); i++) parts.push(spawn(true));

  // Opacidad según la altura: entra suave abajo y se apaga al subir.
  const fade = (y, a) => {
    const p = 1 - y / H;                       // 0 abajo, 1 arriba
    const fin = Math.min(1, (H - y + 40) / 80); // aparece en los primeros 80 px
    return Math.max(0, a * fin * Math.pow(Math.max(0, 1 - p / 0.85), 1.4));
  };

  let last = performance.now();
  let raf = 0;
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';

    while (parts.length < target()) parts.push(spawn(false));
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.t += dt; p.y -= p.vy * dt;
      const x = p.x + Math.sin(p.t * p.freq + p.phase) * p.sway;
      const alpha = fade(p.y, p.a);
      if (p.y < -20 || (p.y < H * 0.5 && alpha <= 0.01)) { parts.splice(i, 1); continue; }
      ctx.globalAlpha = alpha;
      const s = p.r * 2;
      ctx.drawImage(sprite, x - p.r, p.y - p.r, s, s);
    }

    ctx.globalCompositeOperation = 'source-over';
    if (crestOk && now > nextCrest && crests.length < 2) {
      const size = rand(34, 52);
      crests.push({ x: rand(size, W - size), y: H + size, size, vy: rand(32, 48), t: 0, phase: rand(0, 6), spin: rand(-0.25, 0.25) });
      nextCrest = now + rand(7000, 12000);
    }
    for (let i = crests.length - 1; i >= 0; i--) {
      const c = crests[i];
      c.t += dt; c.y -= c.vy * dt;
      const alpha = fade(c.y, 0.9);
      if (c.y < -c.size || (c.y < H * 0.5 && alpha <= 0.01)) { crests.splice(i, 1); continue; }
      const h = c.size, w = h * (crest.naturalWidth / crest.naturalHeight);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(c.x + Math.sin(c.t * 0.9 + c.phase) * 14, c.y);
      ctx.rotate(Math.sin(c.t * 0.7 + c.phase) * 0.18 + c.spin * c.t * 0.1);
      ctx.drawImage(crest, -w / 2, -h / 2, w, h);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    raf = requestAnimationFrame(frame);
  };

  const run = () => { cancelAnimationFrame(raf); last = performance.now(); raf = requestAnimationFrame(frame); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancelAnimationFrame(raf); else run(); });
  run();
}
