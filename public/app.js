import * as E from './engine.js';
import { DRAFT_AT, startGame } from './game.js';

const POS = ['PT', 'DF', 'MC', 'DL'];
const POS_NAME = { PT: 'Porteros', DF: 'Defensas', MC: 'Centrocampistas', DL: 'Delanteros' };

// ---------- utilidades ----------
const store = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } },
};

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

function elapsed(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  if (hh) return `${hh} h ${String(mm).padStart(2, '0')} min`;
  if (mm) return `${mm} min ${String(ss).padStart(2, '0')} s`;
  return `${ss} s`;
}
const clock = (ts) => new Date(ts).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
const posChip = (pos) => h('span', { class: `pos pos-${pos}`, text: pos });

// ---------- estado de la app ----------
const app = {
  backend: null,
  draft: null,
  me: store.get('uesita.me'),          // { teamId, pin, name }
  adminPin: null,
  view: location.hash === '#admin' ? 'admin' : 'boot',   // boot → login | game | board…
  scores: {},                           // mejores marcas del minijuego por equipo
  expanded: new Set(),
  protEdits: {},                        // admin: teamId -> Set(playerIds)
  importText: '',
  form: {},                             // valores de formularios que sobreviven a cada render
  access: null,                        // admin: { pins, emails }
  busy: false,
};
const root = document.getElementById('app');

function toast(msg, kind = 'info') {
  const t = h('div', { class: `toast toast-${kind}`, role: 'status', text: msg });
  document.body.append(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, kind === 'error' ? 6000 : 3500);
}

async function act(fn, okMsg) {
  if (app.busy) return;
  app.busy = true; render();
  try { const r = await fn(); if (okMsg) toast(okMsg, 'ok'); return r; }
  catch (e) { toast(e.message || String(e), 'error'); }
  finally { app.busy = false; render(); }
}

// ---------- vistas ----------
function liveBanner(d) {
  if (!d) return h('section', { class: 'live' }, h('div', { class: 'live-big', text: 'Draft sin preparar' }), h('div', { class: 'live-sub', text: 'El admin todavía no ha cargado las plantillas.' }));
  if (d.status === 'setup') {
    return h('section', { class: 'live' },
      h('div', { class: 'live-kicker', text: 'Preparación' }),
      h('div', { class: 'live-big', text: 'Esperando a que el admin lance el draft' }),
      h('div', { class: 'live-sub', text: `${Object.keys(d.teams).length} mánagers · 2 rondas en serpiente · ${d.order.length} turnos` }));
  }
  if (d.status === 'finished') {
    return h('section', { class: 'live done' },
      h('div', { class: 'live-kicker', text: 'Terminado' }),
      h('div', { class: 'live-big', text: 'Draft finalizado' }),
      h('div', { class: 'live-sub', text: `${d.picks.filter((p) => !p.skipped).length} robos · cerrado a las ${clock(d.finishedAt)}` }));
  }
  const ct = E.currentTurn(d);
  const team = d.teams[ct.teamId];
  const mine = app.me && app.me.teamId === ct.teamId;
  const nextId = d.order[ct.turn + 1];
  return h('section', { class: `live ${mine ? 'mine' : ''}` },
    h('div', { class: 'live-kicker', text: `Ronda ${ct.round} · Turno ${ct.number} de ${ct.total}` }),
    mine ? h('div', { class: 'live-big', text: '¡TE TOCA!' }) : h('div', { class: 'live-big' }, 'Eligiendo: ', h('strong', { text: team.name })),
    h('div', { class: 'live-sub' },
      mine ? 'Elige a quién robar en la lista de rivales. ' : '',
      'Lleva ', h('span', { class: 'since', 'data-since': d.turnStartedAt, text: elapsed(Date.now() - d.turnStartedAt) }),
      ` (desde las ${clock(d.turnStartedAt)})`),
    nextId ? h('div', { class: 'live-next', text: `Después: ${d.teams[nextId].name}${nextId === ct.teamId ? ' (repite)' : ''}` }) : null);
}

const GOOGLE_G = '<svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';

function logout() {
  if (app.me?.via === 'google') app.backend.logout?.();
  app.me = null; store.set('uesita.me', null);
  app.view = 'login'; render();
}

// ---------- flujo: login → minijuego → draft ----------
const params = new URLSearchParams(location.search);
const ss = {
  get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { sessionStorage.setItem(k, v); } catch { /* */ } },
};
let gameStop = null;

function afterLogin() {
  const wantGame = params.has('juego') || (Date.now() < DRAFT_AT && !params.has('draft') && !ss.get('uesita.juegoVisto'));
  if (wantGame) mountGame(); else { app.view = 'board'; render(); }
}

function leaveGame() {
  if (gameStop) { gameStop(); gameStop = null; }
  root.classList.remove('is-game');
  ss.set('uesita.juegoVisto', '1');
  app.view = 'board';
  render();
  window.scrollTo(0, 0);
}

function ranking() {
  const d = app.draft;
  return Object.entries(app.scores || {})
    .filter(([tid]) => d?.teams[tid])
    .map(([tid, x]) => ({ teamId: tid, name: d.teams[tid].name, secs: x.secs, hits: x.hits, wins: x.wins || 0, me: tid === app.me?.teamId }))
    .sort((a, b) => a.secs - b.secs || a.hits - b.hits);
}

function mountGame() {
  app.view = 'game';
  closeSheet();
  const name = app.me && app.draft?.teams[app.me.teamId]?.name;
  gameStop = startGame(root, {
    drawAt: DRAFT_AT,
    who: name ? `Jugando como ${name}` : '',
    onTime: () => { if (!params.has('juego')) leaveGame(); },
    onSkip: leaveGame,
    onDraft: leaveGame,
    onWin: async ({ secs, hits }) => {
      if (!app.me) return { guest: true, ranking: ranking() };
      const r = await app.backend.score(app.me.teamId, app.me.pin, secs, hits);
      await new Promise((res) => setTimeout(res, 400));   // deja llegar la actualización del ranking
      return { ...r, ranking: ranking() };
    },
  });
}

function identityBar(d) {
  if (app.view === 'admin') return null;
  if (app.me && d && d.teams[app.me.teamId]) {
    return h('div', { class: 'me' },
      h('span', {}, 'Eres ', h('strong', { text: d.teams[app.me.teamId].name }), app.me.via === 'google' ? h('span', { class: 'via', text: ' · Google' }) : null),
      h('button', { class: 'link', onclick: logout, text: 'Salir' }));
  }
  if (!d) return null;
  return h('div', { class: 'me' }, h('span', { class: 'muted', text: 'Estás mirando sin entrar.' }),
    h('button', { class: 'link', onclick: () => { app.view = 'login'; render(); }, text: 'Entrar' }));
}

function tabs() {
  const items = [['board', 'Rivales'], ['order', 'Orden'], ['history', 'Historial'], ['teams', 'Plantillas'], ['ranking', 'Ranking']];
  return h('nav', { class: 'tabs' }, items.map(([k, label]) =>
    h('button', { class: app.view === k ? 'on' : '', onclick: () => { app.view = k; render(); }, text: label })));
}

function playerRow(p, { onPick, note } = {}) {
  const cls = `pl pl-${p.status || 'available'}${onPick ? ' pickable' : ''}`;
  const tag = p.status === 'protected' ? h('span', { class: 'tag', text: '🔒 Protegido' })
    : p.status === 'stolen' ? h('span', { class: 'tag', text: '↩ Robado' }) : null;
  const inner = [posChip(p.pos), h('span', { class: 'pl-name', text: p.name }), h('span', { class: 'pl-club', text: p.club }), tag, note, h('span', { class: 'pl-val', text: E.money(p.value) }), p.warning ? h('span', { class: 'warn', title: p.warning, text: '⚠︎' }) : null];
  return onPick ? h('button', { class: cls, onclick: onPick }, inner) : h('div', { class: cls }, inner);
}

function groupByPos(players) {
  return POS.map((pos) => [pos, players.filter((p) => p.pos === pos)]).filter(([, l]) => l.length)
    .concat([['?', players.filter((p) => !POS.includes(p.pos))]].filter(([, l]) => l.length));
}

function boardView(d) {
  if (!d) return h('p', { class: 'empty', text: 'Todavía no hay datos.' });
  const ct = E.currentTurn(d);
  const perspective = ct ? ct.teamId : null;
  const canPick = !!(ct && app.me && app.me.teamId === ct.teamId && !app.busy);
  const opts = perspective ? E.optionsFor(d, perspective)
    : Object.values(d.teams).sort((a, b) => a.rank - b.rank).map((t) => ({ team: t, blocked: null, available: t.players.filter((p) => !(d.protected[t.id] || []).includes(p.id)).length,
      players: t.players.map((p) => ({ ...p, status: (d.protected[t.id] || []).includes(p.id) ? 'protected' : 'available' })) }));

  const head = ct
    ? h('p', { class: 'lead' }, canPick ? 'Toca un jugador para robarlo.' : h('span', {}, 'Opciones de ', h('strong', { text: d.teams[ct.teamId].name }), ' en este turno.'))
    : d.status === 'setup' ? h('p', { class: 'lead', text: 'Listas de protegidos (públicas). Todo lo que no está protegido se podrá robar.' })
      : h('p', { class: 'lead', text: 'Plantillas tras el draft.' });

  return h('div', {}, head, opts.map((o) => {
    const open = app.expanded.has(o.team.id) || (canPick && !o.blocked && app.expanded.size === 0 && false);
    const badge = o.blocked === 'shielded' ? h('span', { class: 'badge b-shield', text: '🛡 Blindado esta ronda' })
      : o.blocked === 'limit' ? h('span', { class: 'badge b-shield', text: 'Límite de 2 robos' })
        : ct ? h('span', { class: 'badge b-ok', text: `${o.available} robables` }) : h('span', { class: 'badge', text: `${o.team.players.length} jug.` });
    const toggle = () => { open ? app.expanded.delete(o.team.id) : app.expanded.add(o.team.id); render(); };
    return h('article', { class: `card ${o.blocked ? 'blocked' : ''}` },
      h('button', { class: 'card-head', onclick: toggle, 'aria-expanded': String(open) },
        h('span', { class: 'rank', text: `${o.team.rank}º` }), h('span', { class: 'card-title', text: o.team.name }), badge, h('span', { class: 'chev', text: open ? '▴' : '▾' })),
      open ? h('div', { class: 'card-body' }, groupByPos(o.players).map(([pos, list]) => h('div', { class: 'grp' },
        h('div', { class: 'grp-title', text: POS_NAME[pos] || 'Otros' }),
        list.map((p) => playerRow(p, { onPick: canPick && !o.blocked && p.status === 'available' ? () => openSheet(p, o.team) : null }))))) : null);
  }));
}

function orderView(d) {
  if (!d) return h('p', { class: 'empty', text: 'Todavía no hay datos.' });
  const n = Object.keys(d.teams).length;
  const rows = [];
  d.order.forEach((tid, i) => {
    if (i % n === 0) rows.push(h('div', { class: 'round-sep', text: `Ronda ${i / n + 1} · ${i === 0 ? 'del último al primero' : 'del primero al último'}` }));
    const pick = d.picks[i];
    const current = d.status === 'running' && i === d.turn;
    rows.push(h('div', { class: `ord ${current ? 'current' : ''} ${pick ? 'done' : ''}` },
      h('span', { class: 'ord-n', text: i + 1 }),
      h('span', { class: 'ord-team', text: d.teams[tid].name }),
      pick ? (pick.skipped ? h('span', { class: 'ord-pick muted', text: 'saltado' })
        : h('span', { class: 'ord-pick' }, posChip(pick.player.pos), ` ${pick.player.name} `, h('span', { class: 'muted', text: `de ${d.teams[pick.from].name}` })))
        : current ? h('span', { class: 'ord-pick now', text: 'eligiendo…' }) : null));
  });
  return h('div', {}, rows);
}

function historyView(d) {
  if (!d || !d.picks.length) return h('p', { class: 'empty', text: 'Aún no hay robos.' });
  return h('div', {}, [...d.picks].reverse().map((p) => h('div', { class: 'hist' },
    h('div', { class: 'hist-top' }, h('span', { class: 'ord-n', text: p.n }), h('strong', { text: d.teams[p.by].name }),
      h('span', { class: 'muted', text: ` · R${p.round} · ${clock(p.at)} · tardó ${elapsed(p.at - (p.turnStartedAt || p.at))}` })),
    p.skipped ? h('div', { class: 'muted', text: 'Turno saltado por el admin' })
      : h('div', {}, 'roba ', posChip(p.player.pos), ' ', h('strong', { text: p.player.name }), ` (${p.player.club}) a `, h('strong', { text: d.teams[p.from].name })),
    p.warning ? h('div', { class: 'warn-line', text: '⚠︎ ' + p.warning }) : null)));
}

function teamsView(d) {
  if (!d) return h('p', { class: 'empty', text: 'Todavía no hay datos.' });
  const sum = E.summary(d);
  const copy = d.picks.length ? h('button', { class: 'btn ghost', onclick: () => copyText(E.summaryText(d), 'Resumen copiado. Pégalo en el grupo.'), text: 'Copiar resumen para WhatsApp' }) : null;
  return h('div', {}, copy, sum.map((r) => {
    const gained = new Set(r.gained.map((g) => g.player.id));
    const prot = new Set(d.protected[r.team.id] || []);
    return h('article', { class: 'card' },
      h('div', { class: 'card-head static' }, h('span', { class: 'rank', text: `${r.team.rank}º` }), h('span', { class: 'card-title', text: r.team.name }), h('span', { class: 'badge', text: `${r.team.players.length} jug.` })),
      h('div', { class: 'card-body' },
        r.gained.length || r.lost.length ? h('div', { class: 'delta' },
          h('div', { class: 'bal' }, 'Balance: ', h('strong', { text: `${E.balance(r) > 0 ? '+' : ''}${E.money(E.balance(r))}` }), h('span', { class: 'muted', text: E.balance(r) > 0 ? ' (cargo)' : E.balance(r) < 0 ? ' (abono)' : '' })),
          r.gained.map((g) => h('div', { class: 'plus' }, '＋ ', h('strong', { text: g.player.name }), ` (${E.money(g.player.value)}) de ${d.teams[g.from].name}`)),
          r.lost.map((l) => h('div', { class: 'minus' }, '－ ', h('strong', { text: l.player.name }), ` (${E.money(l.player.value)}) a ${d.teams[l.to].name}`))) : null,
        groupByPos(r.team.players).map(([pos, list]) => h('div', { class: 'grp' }, h('div', { class: 'grp-title', text: POS_NAME[pos] || 'Otros' }),
          list.map((p) => playerRow({ ...p, status: prot.has(p.id) ? 'protected' : 'available' }, { note: gained.has(p.id) ? h('span', { class: 'tag new', text: 'Nuevo' }) : null }))))));
  }));
}

// ---------- diálogos propios (confirm/prompt no funcionan en todos los navegadores embebidos) ----------
function ask(message, okLabel = 'Confirmar', danger = false) {
  return new Promise((resolve) => {
    let el;
    const done = (v) => { el.remove(); resolve(v); };
    el = h('div', { class: 'overlay', onclick: (e) => { if (e.target === el) done(false); } },
      h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true' },
        h('p', { class: 'sheet-msg', text: message }),
        h('div', { class: 'sheet-actions' }, h('button', { class: 'btn ghost big', onclick: () => done(false), text: 'Cancelar' }),
          h('button', { class: `btn big ${danger ? 'danger-fill' : ''}`, onclick: () => done(true), text: okLabel }))));
    document.body.append(el);
  });
}
async function copyText(text, okMsg) {
  try { await navigator.clipboard.writeText(text); toast(okMsg, 'ok'); return; } catch { /* sin permiso */ }
  let el;
  const ta = h('textarea', { rows: '8', readonly: true });
  ta.value = text;
  el = h('div', { class: 'overlay', onclick: (e) => { if (e.target === el) el.remove(); } },
    h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true' }, h('p', { class: 'sheet-msg', text: 'Mantén pulsado para copiar:' }), ta,
      h('div', { class: 'sheet-actions' }, h('button', { class: 'btn big', onclick: () => el.remove(), text: 'Cerrar' }))));
  document.body.append(el);
  ta.select();
}

// ---------- confirmación de robo ----------
let sheetEl = null;
function closeSheet() { if (sheetEl) { sheetEl.remove(); sheetEl = null; } }
function openSheet(p, fromTeam) {
  closeSheet();
  const d = app.draft;
  const warning = E.goalkeeperWarning(d, app.me.teamId, p);
  const confirm = h('button', { class: 'btn big', text: 'Confirmar robo' });
  confirm.addEventListener('click', async () => {
    confirm.disabled = true;
    const r = await act(() => app.backend.pick(app.me.teamId, app.me.pin, p.id));
    closeSheet();
    if (r) { toast(`Has robado a ${p.name}`, 'ok'); if (r.warning) toast(r.warning, 'warn'); app.expanded.clear(); render(); }
  });
  sheetEl = h('div', { class: 'overlay', onclick: (e) => { if (e.target === sheetEl) closeSheet(); } },
    h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true' },
      h('div', { class: 'sheet-kicker', text: `Turno ${E.currentTurn(d).number} · Ronda ${E.currentTurn(d).round}` }),
      h('div', { class: 'sheet-title' }, 'Robar a ', h('strong', { text: p.name })),
      h('div', { class: 'sheet-sub' }, posChip(p.pos), ` ${p.club} · ${E.money(p.value)} · de `, h('strong', { text: fromTeam.name })),
      warning ? h('div', { class: 'warn-box', text: '⚠︎ ' + warning }) : null,
      h('p', { class: 'muted small', text: `${fromTeam.name} quedará blindado el resto de la ronda. No se puede deshacer desde aquí.` }),
      h('div', { class: 'sheet-actions' }, h('button', { class: 'btn ghost big', onclick: closeSheet, text: 'Cancelar' }), confirm)));
  document.body.append(sheetEl);
}

// ---------- panel de admin ----------
function adminView(d) {
  if (!app.adminPin) {
    const pin = h('input', { id: 'admin-pin', type: 'password', name: 'admin-pin', autocomplete: 'current-password', placeholder: 'PIN de admin', 'aria-label': 'PIN de admin', oninput: (e) => { app.form.admin = e.target.value; } });
    pin.value = app.form.admin || '';
    return h('form', { class: 'panel', onsubmit: async (e) => {
      e.preventDefault();
      const r = await act(() => app.backend.admin(pin.value.trim(), 'check'));
      if (r) { app.adminPin = pin.value.trim(); render(); }
    } }, h('h2', { text: 'Panel de admin' }), h('div', { class: 'row' }, pin, h('button', { class: 'btn', type: 'submit', text: 'Entrar' })),
    app.backend.kind === 'demo' ? h('p', { class: 'hint', text: 'Demo: cualquier PIN vale.' }) : null,
    h('p', {}, h('a', { href: '#', onclick: (e) => { e.preventDefault(); location.hash = ''; app.view = 'board'; render(); }, text: '← Volver al draft' })));
  }
  const A = (action, payload, msg) => act(() => app.backend.admin(app.adminPin, action, payload), msg);
  const sections = [];

  // Control
  const errs = d ? E.setupErrors(d) : ['Importa las plantillas.'];
  const ct = d && E.currentTurn(d);
  sections.push(h('section', { class: 'panel' }, h('h2', { text: 'Control del draft' }),
    h('p', { class: 'muted', text: d ? `Estado: ${{ setup: 'preparación', running: 'en marcha', finished: 'terminado' }[d.status]}${ct ? ` · turno ${ct.number}/${ct.total} (${d.teams[ct.teamId].name})` : ''}` : 'Sin datos' }),
    d && d.status === 'setup' ? h('div', {},
      errs.length ? h('ul', { class: 'errs' }, errs.map((e) => h('li', { text: e }))) : h('p', { class: 'ok', text: 'Todo listo: 5 protegidos por mánager.' }),
      h('button', { class: 'btn big', disabled: !!errs.length || app.busy, onclick: async () => { if (await ask('¿Lanzar el draft ahora? Empieza a elegir ' + d.teams[d.order[0]].name + '.', 'Lanzar')) A('start', {}, 'Draft lanzado'); }, text: '🚀 Lanzar draft' })) : null,
    d && d.status !== 'setup' ? h('div', { class: 'row wrap' },
      h('button', { class: 'btn ghost', disabled: !d.picks.length || app.busy, onclick: async () => { const l = d.picks.at(-1); if (await ask(l.skipped ? '¿Deshacer el último turno saltado?' : `¿Deshacer el robo de ${l.player.name} por ${d.teams[l.by].name}? Volverá a ${d.teams[l.from].name}.`, 'Deshacer')) A('undo', {}, 'Último turno deshecho'); }, text: '↶ Deshacer último' }),
      ct ? h('button', { class: 'btn ghost', disabled: app.busy, onclick: async () => { if (await ask(`¿Saltar el turno de ${d.teams[ct.teamId].name}? Solo para emergencias (p. ej. si no tiene ningún robo posible).`, 'Saltar turno', true)) A('skip', {}, 'Turno saltado'); }, text: '⏭ Saltar turno' }) : null,
      h('button', { class: 'btn danger', disabled: app.busy, onclick: async () => { if (await ask('¿Reiniciar el draft? Se borran todos los robos y las plantillas vuelven a como se importaron. Los protegidos se mantienen.', 'Reiniciar', true)) A('reset', {}, 'Draft reiniciado'); }, text: 'Reiniciar' })) : null));

  // Elegir en nombre del mánager al que le toca
  if (ct) {
    const by = d.teams[ct.teamId];
    const sel = h('select', { id: 'admin-pick', 'aria-label': 'Jugador a robar', style: 'flex:1;min-width:0' }, h('option', { value: '', text: 'Elige jugador…' }),
      Object.values(d.teams).sort((a, b) => a.rank - b.rank).map((t) => {
        const ps = t.players.filter((p) => E.validatePick(d, ct.teamId, p.id).ok);
        return ps.length ? h('optgroup', { label: t.name }, ps.map((p) => h('option', { value: p.id, text: `${p.name} (${p.club})` }))) : null;
      }));
    sel.value = app.form.adminPick || '';
    if (sel.selectedIndex < 0) sel.value = '';
    sel.addEventListener('change', () => { app.form.adminPick = sel.value; });
    sections.push(h('section', { class: 'panel' }, h('h2', { text: `Elegir por ${by.name}` }),
      h('p', { class: 'muted', text: 'Registra el robo en su nombre y pasa al siguiente turno.' }),
      h('div', { class: 'row' }, sel, h('button', { class: 'btn', disabled: app.busy, onclick: async () => {
        if (!sel.value) return;
        const v = E.validatePick(d, ct.teamId, sel.value);
        if (!v.ok) return;
        if (await ask(`¿${by.name} roba a ${v.player.name} de ${d.teams[v.from].name}?${v.warning ? ' ⚠︎ ' + v.warning : ''}`, 'Registrar robo')) { app.form.adminPick = ''; A('pick', { by: ct.teamId, turn: ct.number, playerId: v.player.id }, `${v.player.name}, robado por ${by.name}`); }
      }, text: 'Registrar' }))));
  }

  // Quitar un jugador vendido
  if (d) {
    const sel = h('select', { id: 'remove-player', 'aria-label': 'Jugador a quitar', style: 'flex:1;min-width:0' }, h('option', { value: '', text: 'Elige jugador…' }),
      Object.values(d.teams).sort((a, b) => a.rank - b.rank).map((t) => h('optgroup', { label: t.name },
        t.players.filter((p) => !E.wasStolen(d, p.id)).map((p) => h('option', { value: `${t.id}|${p.id}`, text: `${p.name} (${p.club})` })))));
    sel.value = app.form.remove || '';
    if (sel.selectedIndex < 0) sel.value = '';
    sel.addEventListener('change', () => { app.form.remove = sel.value; });
    sections.push(h('section', { class: 'panel' }, h('h2', { text: 'Quitar jugador vendido' }),
      h('p', { class: 'muted', text: 'Desaparece de la plantilla. No cambia el turno ni los robos.' }),
      h('div', { class: 'row' }, sel, h('button', { class: 'btn', disabled: app.busy, onclick: async () => {
        if (!sel.value) return;
        const [teamId, playerId] = sel.value.split('|');
        const p = d.teams[teamId].players.find((x) => x.id === playerId);
        if (await ask(`¿Quitar a ${p.name} de ${d.teams[teamId].name}?`, 'Quitar', true)) { app.form.remove = ''; A('removePlayer', { teamId, playerId }, `${p.name} quitado`); }
      }, text: 'Quitar' }))));
  }

  // Corregir un protegido con el draft en marcha
  if (d && d.status === 'running') {
    const byRank = Object.values(d.teams).sort((a, b) => a.rank - b.rank);
    const pick = (id, label, key, ok) => {
      const el = h('select', { id, 'aria-label': label, style: 'flex:1 1 160px;min-width:0' }, h('option', { value: '', text: label + '…' }),
        byRank.map((t) => h('optgroup', { label: t.name }, t.players.filter((p) => ok(t, p)).map((p) => h('option', { value: `${t.id}|${p.id}`, text: `${p.name} (${p.club})` })))));
      el.value = app.form[key] || '';
      if (el.selectedIndex < 0) el.value = '';
      el.addEventListener('change', () => { app.form[key] = el.value; });
      return el;
    };
    const isProt = (t, p) => (d.protected[t.id] || []).includes(p.id);
    const out = pick('swap-out', 'Deja de estar protegido', 'swapOut', isProt);
    const inn = pick('swap-in', 'Pasa a estar protegido', 'swapIn', (t, p) => !E.isProtected(d, t.id, p.id));
    sections.push(h('section', { class: 'panel' }, h('h2', { text: 'Corregir un protegido' }),
      h('p', { class: 'muted', text: 'Los dos han de ser del mismo mánager. No cambia el turno ni los robos.' }),
      h('div', { class: 'row wrap' }, out, inn, h('button', { class: 'btn', disabled: app.busy, onclick: async () => {
        if (!out.value || !inn.value) return;
        const [teamId, outId] = out.value.split('|'), [team2, inId] = inn.value.split('|');
        if (teamId !== team2) return toast('Los dos jugadores han de ser del mismo mánager.', 'error');
        const n = (id) => d.teams[teamId].players.find((x) => x.id === id).name;
        const msg = `${n(inId)} protegido en lugar de ${n(outId)}`;
        if (await ask(`${d.teams[teamId].name}: ¿proteger a ${n(inId)} en lugar de ${n(outId)}?`, 'Cambiar')) { app.form.swapOut = app.form.swapIn = ''; A('swapProtected', { teamId, outId, inId }, msg); }
      }, text: 'Cambiar' }))));
  }

  // Precios
  if (d) {
    sections.push(h('section', { class: 'panel' }, h('h2', { text: 'Precios de Biwenger' }),
      h('p', { class: 'muted', text: d.valuesAt ? `Actualizados por última vez: ${new Date(d.valuesAt).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : 'Cargados al importar las plantillas.' }),
      h('button', { class: 'btn', disabled: app.busy, onclick: async () => { const r = await A('refreshValues'); if (r) toast(`Precios actualizados (${r.changed} cambios)`, 'ok'); }, text: '💶 Actualizar precios ahora' })));
  }

  // Importar
  if (!d || d.status === 'setup') {
    const ta = h('textarea', { id: 'import-json', rows: '5', placeholder: 'Pega aquí el JSON que genera el script de Biwenger', oninput: (e) => { app.importText = e.target.value; } });
    ta.value = app.importText;
    sections.push(h('section', { class: 'panel' }, h('h2', { text: '1 · Plantillas de Biwenger' }),
      d ? h('p', { class: 'muted', text: `Cargadas: ${Object.keys(d.teams).length} mánagers${d.source ? ' · ' + d.source : ''}. Reimportar conserva los protegidos que sigan en la plantilla.` }) : null,
      h('button', { class: 'btn', disabled: app.busy, onclick: async () => {
        let j; try { j = await (await fetch('./plantillas.json', { cache: 'no-store' })).json(); } catch { return toast('No encuentro las plantillas preparadas.', 'error'); }
        if (!(await ask(`¿Cargar las plantillas preparadas (${j.source})? Se conservan los protegidos que sigan en cada plantilla.`, 'Cargar'))) return;
        A('import', { teams: j.teams, source: j.source }, 'Plantillas actualizadas');
      }, text: '⬇️ Cargar plantillas preparadas' }),
      h('p', { class: 'muted small', text: 'O pega aquí un JSON exportado de Biwenger:' }),
      ta, h('label', { class: 'chk' }, h('input', { id: 'import-keep', type: 'checkbox', checked: app.form.keep !== false, onchange: (e) => { app.form.keep = e.target.checked; } }), 'Conservar los protegidos ya marcados'),
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn', disabled: app.busy, onclick: () => {
          let j; try { j = JSON.parse(app.importText); } catch { return toast('El texto no es un JSON válido.', 'error'); }
          A('import', { teams: j.teams || j, source: j.source || '', fresh: app.form.keep === false }, 'Plantillas importadas').then(() => { app.importText = ''; app.protEdits = {}; });
        }, text: 'Importar' }),
        d ? h('button', { class: 'btn ghost', disabled: app.busy, onclick: async () => {
          if (await ask('¿Borrar los protegidos de todos los mánagers? Las plantillas se quedan como están.', 'Borrar protegidos', true))
            A('import', { teams: Object.values(d.initialTeams || d.teams), source: d.source || '', fresh: true }, 'Protegidos borrados').then(() => { app.protEdits = {}; });
        }, text: 'Borrar protegidos' }) : null)));
  }

  // Protegidos
  if (d && d.status === 'setup') {
    sections.push(h('section', { class: 'panel' }, h('h2', { text: '2 · Protegidos (5 por mánager)' }),
      Object.values(d.teams).sort((a, b) => a.rank - b.rank).map((t) => {
        const saved = new Set(d.protected[t.id] || []);
        const edit = app.protEdits[t.id] || saved;
        const dirty = app.protEdits[t.id] && (edit.size !== saved.size || [...edit].some((x) => !saved.has(x)));
        const open = app.expanded.has('p:' + t.id);
        return h('article', { class: 'card' },
          h('button', { class: 'card-head', onclick: () => { open ? app.expanded.delete('p:' + t.id) : app.expanded.add('p:' + t.id); render(); } },
            h('span', { class: 'rank', text: `${t.rank}º` }), h('span', { class: 'card-title', text: t.name }),
            h('span', { class: `badge ${saved.size === 5 ? 'b-ok' : 'b-shield'}`, text: `${saved.size}/5` }), h('span', { class: 'chev', text: open ? '▴' : '▾' })),
          open ? h('div', { class: 'card-body' },
            t.players.slice().sort((a, b) => POS.indexOf(a.pos) - POS.indexOf(b.pos)).map((p) => h('label', { class: 'chk' },
              h('input', { type: 'checkbox', checked: edit.has(p.id), onchange: (e) => {
                const s = new Set(app.protEdits[t.id] || saved);
                if (e.target.checked) { if (s.size >= 5) { e.target.checked = false; return toast('Ya hay 5 protegidos.', 'error'); } s.add(p.id); } else s.delete(p.id);
                app.protEdits[t.id] = s; render();
              } }), posChip(p.pos), h('span', { class: 'pl-name', text: p.name }), h('span', { class: 'pl-club', text: p.club }), h('span', { class: 'pl-val', text: E.money(p.value) }))),
            h('div', { class: 'row' }, h('span', { class: 'muted', text: `${edit.size}/5 marcados` }),
              h('button', { class: 'btn', disabled: !dirty || app.busy, onclick: () => A('protected', { teamId: t.id, playerIds: [...edit] }, `Protegidos de ${t.name} guardados`).then(() => { delete app.protEdits[t.id]; render(); }), text: 'Guardar' }))) : null);
      })));
  }

  // Accesos: cuenta de Google o PIN
  if (d) {
    const url = location.href.split('#')[0].split('?')[0];
    const acc = app.access;
    sections.push(h('section', { class: 'panel' }, h('h2', { text: '3 · Acceso de los mánagers' }),
      h('p', { class: 'muted', text: 'Con un Gmail asignado, el mánager entra con su cuenta de Google y su PIN deja de valer. Sin Gmail, entra con PIN.' }),
      acc ? h('div', {}, Object.values(d.teams).sort((a, b) => a.rank - b.rank).map((t) => {
        const saved = acc.emails[t.id] || '';
        const key = 'email-' + t.id;
        const val = app.form[key] ?? saved;
        const input = h('input', { id: key, type: 'email', inputmode: 'email', autocomplete: 'off', placeholder: 'gmail del mánager', value: val, oninput: (e) => { app.form[key] = e.target.value; render(); } });
        const dirty = val.trim().toLowerCase() !== saved;
        const msg = saved
          ? `Draft de Invierno Uesita 🔁\nEnlace: ${url}\nEntra con tu cuenta de Google (${saved}).`
          : `Draft de Invierno Uesita 🔁\nEnlace: ${url}\nTu equipo: ${t.name}\nTu PIN: ${acc.pins[t.id]}\n(No lo compartas)`;
        return h('div', { class: 'accrow' },
          h('div', { class: 'acc-head' }, h('span', { class: 'card-title', text: t.name }),
            saved ? h('span', { class: 'badge b-ok', text: 'Google' }) : h('code', { text: acc.pins[t.id] || '—' })),
          h('div', { class: 'row' }, input,
            h('button', { class: 'btn', disabled: !dirty || app.busy, onclick: async () => {
              const r = await A('setEmail', { teamId: t.id, email: val }, val.trim() ? `${t.name} entrará con Google` : `${t.name} vuelve a entrar con PIN`);
              if (r) { app.access = { pins: r.pins, emails: r.emails }; delete app.form[key]; render(); }
            }, text: 'Guardar' })),
          h('div', { class: 'row' },
            h('button', { class: 'link', onclick: () => copyText(msg, 'Mensaje copiado'), text: 'Copiar mensaje' }),
            saved ? null : h('button', { class: 'link', onclick: async () => { if (!(await ask(`¿Generar un PIN nuevo para ${t.name}? El anterior dejará de valer.`, 'Generar'))) return; const r = await A('regenPin', { teamId: t.id }); if (r) { app.access = { ...acc, pins: r.pins }; render(); } }, text: 'PIN nuevo' })));
      }))
        : h('button', { class: 'btn ghost', onclick: async () => { const r = await A('access'); if (r) { app.access = { pins: r.pins || {}, emails: r.emails || {} }; render(); } }, text: 'Ver accesos' })));
  }

  return h('div', {}, h('div', { class: 'row between' }, h('h1', { class: 'admin-title', text: 'Admin' }),
    h('a', { class: 'admin-back', href: '#', onclick: (e) => { e.preventDefault(); location.hash = ''; app.view = 'board'; render(); }, text: 'Ver el draft →' })), sections);
}

// ---------- pantalla de login ----------
function loginView(d) {
  const ms = DRAFT_AT - Date.now();
  const mins = Math.max(0, Math.ceil(ms / 60000));
  const google = d?.google || {};
  const pinTeams = d ? Object.values(d.teams).filter((t) => !google[t.id]).sort((a, b) => a.name.localeCompare(b.name, 'es')) : [];
  const gBtn = h('button', { class: 'gbtn', type: 'button', disabled: app.busy || app.backend.kind === 'demo', onclick: async () => {
    app.form.loginError = '';
    try {
      app.busy = true; render();
      const r = await app.backend.googleLogin();
      app.me = { teamId: r.teamId, via: 'google' }; store.set('uesita.me', app.me);
      toast(`Hola, ${r.name}`, 'ok');
      app.busy = false;
      afterLogin();
    } catch (e) {
      app.busy = false;
      const m = e.message || String(e);
      app.form.loginError = /popup-closed|cancelled-popup|user-cancelled/.test(m) ? '' : /popup-blocked/.test(m) ? 'El navegador ha bloqueado la ventana de Google. Permite las ventanas emergentes o abre la web en Chrome o Safari.' : m;
      render();
    }
  } });
  gBtn.innerHTML = GOOGLE_G;
  gBtn.append(h('span', { text: 'Entrar con Google' }));

  let pinForm = null;
  if (pinTeams.length && (app.form.showPin || app.backend.kind === 'demo')) {
    const sel = h('select', { id: 'login-team', 'aria-label': 'Tu equipo', onchange: (e) => { app.form.team = e.target.value; } }, h('option', { value: '', text: '¿Cuál es tu equipo?' }),
      pinTeams.map((t) => h('option', { value: t.id, text: t.name })));
    sel.value = app.form.team || '';
    const pin = h('input', { id: 'login-pin', class: 'secret', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', name: 'team-pin', maxlength: '6', placeholder: 'PIN', 'aria-label': 'PIN de tu equipo', oninput: (e) => { e.target.value = e.target.value.replace(/\D/g, ''); app.form.pin = e.target.value; } });
    pin.value = app.form.pin || '';
    pinForm = h('form', { class: 'pinform', onsubmit: async (e) => {
      e.preventDefault();
      if (!sel.value) return toast('Elige tu equipo.', 'error');
      if (!/^\d{6}$/.test(pin.value.trim()) && app.backend.kind !== 'demo') return toast('El PIN tiene 6 cifras.', 'error');
      const r = await act(() => app.backend.login(sel.value, pin.value.trim()));
      if (!r) { app.form.pin = ''; render(); return; }
      app.me = { teamId: sel.value, pin: pin.value.trim(), via: 'pin' }; store.set('uesita.me', app.me); app.form = {};
      toast(`Hola, ${r.name}`, 'ok');
      afterLogin();
    } }, sel, pin, h('button', { class: 'btn', type: 'submit', disabled: app.busy, text: 'Entrar' }));
  }

  return h('section', { class: 'login-screen' },
    h('img', { class: 'login-crest', src: 'escudo.png', alt: 'Escudo del U.E. Sant Andreu', width: '120', height: '123' }),
    h('h1', { class: 'login-title', text: 'UESITA' }),
    h('div', { class: 'login-sub', text: 'DRAFT DE INVIERNO' }),
    ms > 0 ? h('div', { class: 'login-count' }, 'Empieza en ', h('strong', { text: `${Math.floor(mins / 60)} h ${String(mins % 60).padStart(2, '0')} min` }), ' · miércoles 23, 20:00') : h('div', { class: 'login-count' }, h('strong', { text: '¡El draft está abierto!' })),
    h('div', { class: 'login-card' },
      h('p', { class: 'login-lead', text: 'Entra con el Gmail que diste al admin para jugar al minijuego y robar en el draft.' }),
      gBtn,
      app.form.loginError ? h('p', { class: 'login-error', text: app.form.loginError }) : null,
      pinForm,
      pinTeams.length && !app.form.showPin && app.backend.kind !== 'demo' ? h('button', { class: 'link small', type: 'button', onclick: () => { app.form.showPin = true; render(); }, text: 'Mi equipo todavía entra con PIN' }) : null,
      app.backend.kind === 'demo' ? h('span', { class: 'hint', text: 'Demo: entra con cualquier equipo y cualquier PIN' }) : null),
    Date.now() < DRAFT_AT || params.has('juego')
      ? h('button', { class: 'guest-play', type: 'button', onclick: mountGame, text: '🎮 JUGAR SIN ENTRAR' })
      : h('button', { class: 'link small spect', type: 'button', onclick: () => { app.view = 'board'; render(); }, text: 'Mirar el draft sin entrar' }),
    Date.now() < DRAFT_AT ? h('p', { class: 'guest-note', text: 'Sin entrar puedes jugar, pero tu marca no cuenta para el ranking.' }) : null);
}

function rankingView() {
  const list = ranking();
  if (!list.length) return h('p', { class: 'empty', text: 'Nadie ha adiestrado todavía a Carrasco Perro.' });
  return h('div', {}, h('p', { class: 'lead', text: 'Mejor tiempo de cada mánager adiestrando a Carrasco Perro.' }),
    h('div', { class: 'card' }, h('div', { class: 'card-body rank-list' }, list.map((x, i) => h('div', { class: `rk ${x.me ? 'me' : ''}` },
      h('span', { class: 'rk-pos', text: ['🥇', '🥈', '🥉'][i] || `${i + 1}.` }),
      h('span', { class: 'rk-name', text: x.name }),
      h('span', { class: 'rk-meta', text: `${x.hits} golpes · ${x.wins} ${x.wins === 1 ? 'vez' : 'veces'}` }),
      h('span', { class: 'rk-time', text: `${x.secs} s` }))))),
    Date.now() < DRAFT_AT ? h('button', { class: 'btn', onclick: mountGame, text: '🎮 Jugar otra vez' }) : null);
}

// ---------- render ----------
function render() {
  if (!app.backend) return;   // aún no ha arrancado
  if (app.view === 'game' || app.view === 'boot') return;   // el minijuego pinta su propia pantalla
  const d = app.draft;
  if (app.view === 'login') {
    root.replaceChildren(loginView(d), h('footer', { class: 'login-foot' },
      h('a', { class: 'credit', href: 'https://www.cerocaos.es/', target: '_blank', rel: 'noopener' },
        'Desarrollado por', h('img', { src: 'cerocaos.png', alt: '', width: '17', height: '22' }), h('strong', { text: 'CeroCaos' }))));
    return;
  }
  const scroll = window.scrollY;
  const focusId = document.activeElement && document.activeElement.id;
  root.replaceChildren(...[
    h('header', { class: 'top' },
      h('div', { class: 'brand-wrap' }, h('img', { class: 'crest', src: 'escudo.png', alt: '', width: '47', height: '48' }),
        h('div', {}, h('div', { class: 'brand', text: 'UESITA' }), h('div', { class: 'brand-sub', text: 'Draft de Invierno · 23 dic' }))),
      app.backend?.kind === 'demo' ? h('span', { class: 'demo', text: 'DEMO' }) : null),
    app.view === 'admin' ? null : liveBanner(d),
    app.backend?.kind === 'demo' && app.view !== 'admin' && d?.status === 'running' && (!app.me || app.me.teamId !== E.currentTurn(d).teamId)
      ? h('button', { class: 'btn ghost demo-btn', onclick: () => { app.me = { teamId: E.currentTurn(d).teamId, pin: '0' }; store.set('uesita.me', app.me); render(); }, text: 'Demo: ponerme en la piel de quien elige' }) : null,
    identityBar(d),
    app.view === 'admin' ? null : tabs(),
    h('main', {}, app.view === 'admin' ? adminView(d) : ({ board: boardView, order: orderView, history: historyView, teams: teamsView, ranking: rankingView }[app.view] || boardView)(d)),
    h('footer', {},
      h('a', { class: 'credit', href: 'https://www.cerocaos.es/', target: '_blank', rel: 'noopener' },
        'Desarrollado por', h('img', { src: 'cerocaos.png', alt: '', width: '17', height: '22' }), h('strong', { text: 'CeroCaos' })),
      app.view !== 'admin' && Date.now() < DRAFT_AT ? h('button', { class: 'link footer-admin', onclick: mountGame, text: '🎮 Volver al minijuego' }) : null,
      app.view === 'admin' ? null : h('a', { class: 'footer-admin', href: '#admin', onclick: () => { app.view = 'admin'; setTimeout(render); }, text: 'Admin' })),
  ].filter(Boolean));
  window.scrollTo(0, scroll);
  if (focusId) document.getElementById(focusId)?.focus();
}

// Sin zoom en el móvil: iOS ignora user-scalable=no, así que se bloquea también el gesto de pellizco y el doble toque.
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
let lastTouchEnd = 0;
document.addEventListener('touchend', (e) => { const now = Date.now(); if (now - lastTouchEnd < 300) e.preventDefault(); lastTouchEnd = now; }, { passive: false });

setInterval(() => {
  for (const el of document.querySelectorAll('[data-since]')) el.textContent = elapsed(Date.now() - Number(el.dataset.since));
}, 1000);
window.addEventListener('hashchange', () => {
  if (location.hash === '#admin') { if (gameStop) { gameStop(); gameStop = null; root.classList.remove('is-game'); } app.view = 'admin'; }
  else if (app.view === 'admin') app.view = app.me ? 'board' : 'login';
  render();
});

// Aviso cuando te toca (vibración + título de la pestaña)
let lastTurnKey = null;
function notifyTurn(d) {
  const ct = d && E.currentTurn(d);
  const key = ct ? `${ct.turn}:${ct.teamId}` : null;
  const mine = ct && app.me && app.me.teamId === ct.teamId;
  document.title = mine ? '¡TE TOCA! · Draft Uesita' : 'Draft de Invierno · Uesita';
  if (mine && key !== lastTurnKey && lastTurnKey !== null) { try { navigator.vibrate?.([200, 100, 200]); } catch { /* */ } toast('¡Te toca elegir!', 'ok'); }
  lastTurnKey = key;
}

export async function start(backendPromise) {
  root.replaceChildren(h('p', { class: 'empty', text: 'Cargando draft…' }));
  try {
    app.backend = await backendPromise;
  } catch (e) {
    root.replaceChildren(h('p', { class: 'empty', text: 'No se ha podido conectar: ' + (e.message || e) }));
    return;
  }
  app.backend.subscribeScores?.((best) => { app.scores = best; if (app.view === 'ranking') render(); });
  // Si la sesión de Google se ha cerrado o caducado, se olvida quién eras.
  app.backend.onAuth?.((user) => {
    if (!user && app.me?.via === 'google') {
      app.me = null; store.set('uesita.me', null);
      if (app.view !== 'admin') { if (gameStop) { gameStop(); gameStop = null; root.classList.remove('is-game'); } app.view = 'login'; }
      render();
    }
  });
  const timer = setTimeout(() => { if (!app.draft) toast('La conexión está tardando. Revisa tu cobertura.', 'warn'); }, 10000);
  let first = true;
  app.backend.subscribe((d) => {
    clearTimeout(timer);
    app.draft = d;
    if (first) {
      first = false;
      if (app.view === 'boot') {
        if (app.me && d && !d.teams[app.me.teamId]) { app.me = null; store.set('uesita.me', null); }
        if (app.me) afterLogin(); else app.view = 'login';
      }
    }
    if (d && d.status !== 'running') closeSheet();
    if (sheetEl && d && app.me && E.currentTurn(d)?.teamId !== app.me.teamId) closeSheet();
    notifyTurn(d);
    render();
  }, (e) => toast('Error de conexión: ' + e.message, 'error'));
  render();
}
