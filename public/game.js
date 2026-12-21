// Minijuego previo al draft: «Adiestra al malvado Carrasco Perro mientras esperas».
// Se muestra hasta la hora del draft y luego la página se recarga sola y enseña el draft.
// Las imágenes (864×1152) ya traen dibujados el título, la barra y los botones: aquí se
// superponen en su sitio la cuenta atrás, la barra de vida viva, los números de daño y las zonas táctiles.

// Miércoles 23/12/2026 a las 20:00, hora de Madrid.
export const DRAFT_AT = Date.UTC(2026, 11, 23, 19, 0, 0);

const ART_W = 864, ART_H = 1152;
const MAX_HP = 40;
const SEGMENTS = 14;
const DODGE = 0.25;          // probabilidad de que esquive si no está atado
const STUN_MS = 4000;        // «Correa» lo deja quieto
const CORREA_COOLDOWN = 7000;
const HURT_MS = 480;

const FRAMES = {
  intro: 'juego/intro.webp',
  pelo: 'juego/pelo.webp',
  peloDolor: 'juego/pelo-dolor.webp',
  calvo: 'juego/calvo.webp',
  calvoDolor: 'juego/calvo-dolor.webp',
};

// Posiciones en píxeles de la ilustración original.
const POS = {
  hours: [363, 40, 106, 40],     // x, y, ancho, alto (encima del primer hueco amarillo)
  minutes: [77, 96, 82, 40],
  bar: [295, 216, 302, 36],
  dialog: [130, 944, 604, 96],
  ciclo: [144, 985, 275, 48],
  toldo: [445, 985, 271, 48],
  montser: [145, 1057, 274, 48],
  correa: [445, 1057, 271, 49],
  bump: [436, 287, 46, 31],      // sobre el pelo
  bumpBald: [436, 285, 46, 31],  // sobre la calva (el cráneo queda unos píxeles más abajo)
  hit: [400, 330, 0, 0],         // de dónde salen los números de daño
};

const ATTACKS = {
  ciclo: { label: 'Ciclo', dmg: 2 },
  toldo: { label: 'Toldo', dmg: 3 },
  montser: { label: 'Montser', dmg: -1 },   // le da vida
  correa: { label: 'Correa', dmg: 5, stun: true },
};

const pct = (v, total) => `${(v / total) * 100}%`;
function place(el, [x, y, w, h]) {
  el.style.left = pct(x, ART_W); el.style.top = pct(y, ART_H);
  if (w) el.style.width = pct(w, ART_W);
  if (h) el.style.height = pct(h, ART_H);
  return el;
}
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* */ } },
};

export function startGame(root, { drawAt = DRAFT_AT, onTime, onSkip, onWin, onDraft, who = '' }) {
  // Precarga de fotogramas para que los cambios sean instantáneos.
  for (const src of Object.values(FRAMES)) { const i = new Image(); i.src = src; }

  const wrap = el('div', 'game');
  // Fondo a pantalla completa: la misma escena desenfocada rellena lo que no ocupa la ilustración.
  const bg = el('img', 'game-bg');
  bg.alt = '';
  bg.src = FRAMES.intro;
  const top = el('div', 'game-top');
  const crest = el('img', 'game-crest'); crest.src = 'escudo.png'; crest.alt = '';
  top.append(crest, el('div', 'game-title', 'UESITA · DRAFT DE INVIERNO'));
  if (who) top.append(el('div', 'game-who', who));
  const stage = el('div', 'stage');
  const img = el('img', 'frame');
  img.alt = 'Carrasco Perro, el villano, en un castillo en llamas';
  img.src = FRAMES.intro;
  stage.append(img);

  const hours = place(el('div', 'cd'), POS.hours);
  const minutes = place(el('div', 'cd'), POS.minutes);
  const bar = place(el('div', 'hp'), POS.bar);
  const segs = Array.from({ length: SEGMENTS }, () => bar.appendChild(el('i')));
  const bump = place(el('div', 'bump'), POS.bump);
  bump.innerHTML = '<svg viewBox="0 0 13 9" shape-rendering="crispEdges" aria-hidden="true"><path fill="#7a1f2b" d="M3 1h7v1h1v1h1v5H1V3h1V2h1z"/><path fill="#e0566b" d="M4 2h5v1h1v1h1v3H2V4h1V3h1z"/><path fill="#ff9aa8" d="M4 3h2v1H5v1H4z"/><path fill="#fff" d="M5 3h1v1H5z"/></svg>';
  const fxLayer = el('div', 'fxl');
  const stun = el('div', 'stun', '¡QUIETO!');
  const dialog = place(el('div', 'dialog', 'ADIESTRA AL MALVADO\nCARRASCO PERRO MIENTRAS\nESPERAS.'), POS.dialog);
  const prompt = el('div', 'prompt', '▶ TOCA PARA EMPEZAR');
  const startBtn = el('button', 'start');
  startBtn.setAttribute('aria-label', 'Empezar a jugar');
  const buttons = {};
  for (const [k, a] of Object.entries(ATTACKS)) {
    const b = place(el('button', `atk atk-${k}`), POS[k]);
    b.setAttribute('aria-label', a.dmg < 0 ? `${a.label}: le da ${-a.dmg} de vida` : `${a.label}: quita ${a.dmg} de vida`);
    b.hidden = true;
    buttons[k] = b;
    stage.append(b);
  }
  const cool = el('span', 'cool'); buttons.correa.append(cool);
  const win = el('div', 'win');
  win.hidden = true;
  stage.append(hours, minutes, bar, bump, fxLayer, stun, dialog, prompt, startBtn, win);

  const note = el('p', 'game-note');
  const skip = el('button', 'skip', 'SALTAR E IR AL DRAFT ▶');
  skip.addEventListener('click', () => onSkip && onSkip());
  const bottom = el('div', 'game-bottom');
  bottom.append(skip, note);
  wrap.append(bg, top, stage, bottom);
  root.classList.add('is-game');
  root.replaceChildren(wrap);

  // Tamaño: la ilustración entera cabe en la pantalla del móvil.
  const fit = () => {
    const vw = window.innerWidth, vh = window.innerHeight;
    const w = Math.min(vw, 720, (vh - top.offsetHeight - bottom.offsetHeight - 16) * ART_W / ART_H);
    stage.style.width = `${Math.max(280, w)}px`;
    stage.style.setProperty('--u', `${Math.max(280, w) / ART_W}px`);
  };
  fit();
  window.addEventListener('resize', fit);

  // Cuenta atrás
  let timeUp = false;
  const tick = () => {
    const ms = Math.max(0, drawAt - Date.now());
    if (ms === 0 && !timeUp) { timeUp = true; onTime(); }
    const totalMin = Math.ceil(ms / 60000);
    hours.textContent = String(Math.floor(totalMin / 60));
    minutes.textContent = String(totalMin % 60).padStart(2, '0');
  };
  tick();
  const timer = setInterval(tick, 1000);
  note.textContent = `El draft se abre aquí mismo el miércoles 23 a las 20:00.`;

  // Estado de la partida
  let s;
  let started = false;
  const reset = () => {
    s = { hp: MAX_HP, ciclos: 0, bald: false, bump: false, stunUntil: 0, correaReady: 0, hurtUntil: 0, hits: 0, start: Date.now(), over: false };
    win.hidden = true;
    render();
  };

  const frame = () => {
    if (!started) return FRAMES.intro;
    const hurt = Date.now() < s.hurtUntil;
    return s.bald ? (hurt ? FRAMES.calvoDolor : FRAMES.calvo) : (hurt ? FRAMES.peloDolor : FRAMES.pelo);
  };

  function render() {
    const want = frame();
    if (!img.src.endsWith(want)) { img.src = want; bg.src = want; }
    const filled = Math.ceil((Math.max(0, s.hp) / MAX_HP) * SEGMENTS);
    const lvl = s.hp / MAX_HP > 0.5 ? 'g' : s.hp / MAX_HP > 0.25 ? 'y' : 'r';
    segs.forEach((seg, i) => { seg.className = i < filled ? lvl : ''; });
    bump.classList.toggle('on', s.bump);
    place(bump, s.bald ? POS.bumpBald : POS.bump);
    const now = Date.now();
    const stunned = now < s.stunUntil;
    stun.classList.toggle('on', stunned && !s.over);
    stage.classList.toggle('stunned', stunned);
    const cd = Math.max(0, s.correaReady - now);
    buttons.correa.classList.toggle('wait', cd > 0);
    cool.textContent = cd > 0 ? `${Math.ceil(cd / 1000)}` : '';
  }

  function floatText(text, cls) {
    const t = place(el('div', `pop ${cls}`, text), [POS.hit[0] + (Math.random() * 160 - 60), POS.hit[1] + (Math.random() * 60 - 30), 0, 0]);
    fxLayer.append(t);
    setTimeout(() => t.remove(), 1100);
  }
  function banner(text) {
    const b = el('div', 'banner', text);
    fxLayer.append(b);
    setTimeout(() => b.remove(), 1600);
  }

  function attack(key) {
    if (s.over) return;
    const a = ATTACKS[key];
    const now = Date.now();
    if (key === 'correa' && now < s.correaReady) return;
    try { navigator.vibrate?.(a.dmg > 0 ? 35 : 15); } catch { /* */ }

    if (a.dmg < 0) {           // Montser: le da vida
      s.hp = Math.min(MAX_HP, s.hp - a.dmg);
      floatText(`+${-a.dmg}`, 'heal');
      banner('¡SE VIENE ARRIBA!');
      render();
      return;
    }
    if (key === 'correa') s.correaReady = now + CORREA_COOLDOWN;
    const stunned = now < s.stunUntil;
    if (!stunned && Math.random() < DODGE) {
      floatText('¡ESQUIVA!', 'miss');
      render();
      return;
    }
    s.hp -= a.dmg;
    s.hits += 1;
    s.hurtUntil = now + HURT_MS;
    floatText(`-${a.dmg}`, 'dmg');
    stage.classList.remove('shake'); void stage.offsetWidth; stage.classList.add('shake');
    if (key === 'ciclo') {
      s.ciclos += 1;
      if (s.ciclos === 2 && !s.bald) { s.bald = true; banner('¡SE LE CAE EL PELO!'); }
    }
    if (key === 'toldo' && !s.bump) { s.bump = true; banner('¡CHICHÓN!'); }
    if (a.stun) { s.stunUntil = now + STUN_MS; }
    render();
    setTimeout(render, HURT_MS + 20);
    if (s.hp <= 0) finish();
  }

  function finish() {
    s.over = true;
    const secs = Math.max(1, Math.round((Date.now() - s.start) / 1000));
    const hits = s.hits;
    const title = el('div', 'win-title', '¡ADIESTRADO!');
    const mine = el('div', 'win-sub', `${hits} golpes · ${secs} s`);
    const status = el('div', 'win-sub dim', 'Guardando tu marca…');
    const list = el('ol', 'win-rank');
    const again = el('button', 'win-btn ghost', 'OTRA VEZ');
    again.addEventListener('click', reset);
    const go = el('button', 'win-btn', 'IR AL DRAFT ▶');
    go.addEventListener('click', () => onDraft && onDraft());
    const actions = el('div', 'win-actions'); actions.append(again, go);
    setTimeout(() => {
      win.replaceChildren(title, mine, status, list, actions);
      win.hidden = false;
    }, HURT_MS);
    Promise.resolve(onWin ? onWin({ secs, hits }) : null).then((r) => {
      if (!r) { status.textContent = 'Entra con tu cuenta para guardar la marca.'; return; }
      if (r.guest) status.textContent = 'Juegas sin entrar: tu marca no cuenta para el ranking.';
      else {
        status.textContent = r.record ? '¡NUEVO RÉCORD PERSONAL!' : `Tu mejor marca: ${r.best.secs} s`;
        status.classList.toggle('dim', !r.record);
      }
      list.replaceChildren(...(r.ranking || []).slice(0, 6).map((x, i) => {
        const li = el('li', x.me ? 'me' : '');
        li.append(el('span', 'pos', `${i + 1}.`), el('span', 'nm', x.name), el('span', 'tm', `${x.secs} s`));
        return li;
      }));
    }).catch((e) => { status.textContent = 'No se ha podido guardar: ' + (e.message || e); });
  }

  reset();
  startBtn.addEventListener('click', () => {
    started = true;
    dialog.hidden = true; prompt.hidden = true; startBtn.hidden = true;
    for (const b of Object.values(buttons)) b.hidden = false;
    reset();
  });
  for (const [k, b] of Object.entries(buttons)) b.addEventListener('click', () => attack(k));

  const ui = setInterval(() => { if (s) render(); }, 250);
  return () => { clearInterval(timer); clearInterval(ui); window.removeEventListener('resize', fit); };
}
