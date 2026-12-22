// Motor de reglas del Draft de Invierno · Liga Uesita
// Lo usan tanto la API (servidor, fuente de verdad) como la interfaz (para pintar opciones).
// Todas las funciones son puras: reciben un estado y devuelven uno nuevo.

export const RULES = {
  rounds: 2,            // dos rondas en serpiente
  protectCount: 5,      // hay que proteger exactamente 5
  maxRobsSameRival: 2,  // máximo de robos al mismo mánager en todo el draft
};

const clone = (o) => JSON.parse(JSON.stringify(o));

/** Orden de turnos: R1 del último al primero, R2 del primero al último (serpiente). */
export function buildOrder(teams, rounds = RULES.rounds) {
  const byRank = Object.values(teams).sort((a, b) => a.rank - b.rank).map((t) => t.id);
  const reverse = [...byRank].reverse();
  const order = [];
  for (let r = 0; r < rounds; r++) order.push(...(r % 2 === 0 ? reverse : byRank));
  return order;
}

export function teamCount(state) {
  return Object.keys(state.teams).length;
}

export function roundOfTurn(state, turn) {
  return Math.floor(turn / teamCount(state)) + 1;
}

export function currentTurn(state) {
  if (state.status !== 'running' || state.turn >= state.order.length) return null;
  const teamId = state.order[state.turn];
  return { turn: state.turn, number: state.turn + 1, total: state.order.length, round: roundOfTurn(state, state.turn), teamId };
}

/** Un mánager que ha perdido un jugador en la ronda actual queda blindado hasta la siguiente. */
export function isShielded(state, teamId, round) {
  return state.picks.some((p) => !p.skipped && p.round === round && p.from === teamId);
}

export function ownerOf(state, playerId) {
  for (const t of Object.values(state.teams)) if (t.players.some((p) => p.id === playerId)) return t.id;
  return null;
}

/** Jugadores ganados en este draft: quedan protegidos para su nuevo dueño. */
export function wasStolen(state, playerId) {
  return state.picks.some((p) => !p.skipped && p.player.id === playerId);
}

export function isProtected(state, teamId, playerId) {
  return (state.protected[teamId] || []).includes(playerId) || wasStolen(state, playerId);
}

export function robCount(state, by, from) {
  return state.picks.filter((p) => !p.skipped && p.by === by && p.from === from).length;
}

/** Aviso (no bloquea): portero de un club distinto al de los porteros que ya tiene. */
export function goalkeeperWarning(state, by, player) {
  if (player.pos !== 'PT') return null;
  const mine = state.teams[by].players.filter((p) => p.pos === 'PT' && p.club !== player.club);
  if (!mine.length) return null;
  const clubs = [...new Set(mine.map((p) => p.club))].join(', ');
  return `Portero de ${player.club}: ya tienes portero de ${clubs}. Al inicio de la jornada se expulsará el de menor valor.`;
}

/**
 * Estado de cada rival para el mánager que elige: si está blindado, si ha llegado al límite
 * de robos y qué jugadores se le pueden robar.
 */
export function optionsFor(state, by) {
  const ct = currentTurn(state);
  const round = ct ? ct.round : null;
  return Object.values(state.teams)
    .filter((t) => t.id !== by)
    .sort((a, b) => a.rank - b.rank)
    .map((t) => {
      const shielded = round != null && isShielded(state, t.id, round);
      const limit = robCount(state, by, t.id) >= RULES.maxRobsSameRival;
      const players = t.players.map((p) => {
        let status = 'available';
        if ((state.protected[t.id] || []).includes(p.id)) status = 'protected';
        else if (wasStolen(state, p.id)) status = 'stolen';
        return { ...p, status, warning: status === 'available' ? goalkeeperWarning(state, by, p) : null };
      });
      const blocked = shielded ? 'shielded' : limit ? 'limit' : null;
      const available = blocked ? 0 : players.filter((p) => p.status === 'available').length;
      return { team: t, blocked, available, players };
    });
}

export function hasAnyOption(state, by) {
  return optionsFor(state, by).some((o) => o.available > 0);
}

/** Comprueba un robo. Devuelve { ok, error } o { ok, from, player, warning }. */
export function validatePick(state, by, playerId) {
  const ct = currentTurn(state);
  if (state.status !== 'running') return { ok: false, error: 'El draft no está en marcha.' };
  if (!ct) return { ok: false, error: 'El draft ya ha terminado.' };
  if (ct.teamId !== by) return { ok: false, error: 'No es tu turno.' };
  const from = ownerOf(state, playerId);
  if (!from) return { ok: false, error: 'Ese jugador no está en ninguna plantilla.' };
  if (from === by) return { ok: false, error: 'No puedes elegir a un jugador tuyo.' };
  const player = state.teams[from].players.find((p) => p.id === playerId);
  if ((state.protected[from] || []).includes(playerId)) return { ok: false, error: `${player.name} está protegido.` };
  if (wasStolen(state, playerId)) return { ok: false, error: `${player.name} ya fue robado en este draft y queda protegido.` };
  if (isShielded(state, from, ct.round)) return { ok: false, error: `${state.teams[from].name} ya ha perdido un jugador en esta ronda y está blindado.` };
  if (robCount(state, by, from) >= RULES.maxRobsSameRival) return { ok: false, error: `Ya has robado ${RULES.maxRobsSameRival} veces a ${state.teams[from].name}.` };
  return { ok: true, from, player, warning: goalkeeperWarning(state, by, player) };
}

export function applyPick(state, by, playerId, now = Date.now()) {
  const v = validatePick(state, by, playerId);
  if (!v.ok) throw new Error(v.error);
  const s = clone(state);
  const ct = currentTurn(s);
  s.teams[v.from].players = s.teams[v.from].players.filter((p) => p.id !== playerId);
  s.teams[by].players.push(v.player);
  s.picks.push({ n: ct.number, round: ct.round, by, from: v.from, player: v.player, warning: v.warning, at: now, turnStartedAt: s.turnStartedAt });
  return advance(s, now);
}

/** Solo admin: saltar un turno (emergencia, p. ej. si un mánager no tiene ningún robo posible). */
export function applySkip(state, now = Date.now()) {
  const ct = currentTurn(state);
  if (!ct) throw new Error('No hay turno en curso.');
  const s = clone(state);
  s.picks.push({ n: ct.number, round: ct.round, by: ct.teamId, skipped: true, at: now, turnStartedAt: s.turnStartedAt });
  return advance(s, now);
}

function advance(s, now) {
  s.turn += 1;
  s.turnStartedAt = now;
  if (s.turn >= s.order.length) {
    s.status = 'finished';
    s.finishedAt = now;
  }
  return s;
}

/** Solo admin: deshacer el último turno (devuelve el jugador a su dueño anterior). */
export function undoLast(state, now = Date.now()) {
  if (!state.picks.length) throw new Error('No hay nada que deshacer.');
  const s = clone(state);
  const last = s.picks.pop();
  if (!last.skipped) {
    s.teams[last.by].players = s.teams[last.by].players.filter((p) => p.id !== last.player.id);
    s.teams[last.from].players.push(last.player);
  }
  s.turn -= 1;
  s.status = 'running';
  s.finishedAt = null;
  s.turnStartedAt = last.turnStartedAt || now;
  return s;
}

/** Solo admin: quita de una plantilla a un jugador que su mánager ya no tiene (p. ej. vendido). No toca turnos ni robos. */
export function removePlayer(state, teamId, playerId) {
  const t = state.teams[teamId];
  if (!t) throw new Error('Mánager desconocido.');
  const player = t.players.find((p) => p.id === playerId);
  if (!player) throw new Error('Ese jugador no está en la plantilla.');
  if (wasStolen(state, playerId)) throw new Error(`${player.name} ya fue robado en este draft: deshaz antes ese turno.`);
  const s = clone(state);
  const drop = (team) => { if (team) team.players = team.players.filter((p) => p.id !== playerId); };
  drop(s.teams[teamId]);
  drop(s.initialTeams?.[teamId]);   // para que no reaparezca al reiniciar
  if (s.protected[teamId]) s.protected[teamId] = s.protected[teamId].filter((id) => id !== playerId);
  return s;
}

/** Solo admin: corrige un protegido mal puesto (sale uno, entra otro). No toca turnos ni robos. */
export function swapProtected(state, teamId, outId, inId) {
  const t = state.teams[teamId];
  if (!t) throw new Error('Mánager desconocido.');
  const prot = state.protected[teamId] || [];
  if (!prot.includes(outId)) throw new Error('El jugador que sale no está protegido.');
  const player = t.players.find((p) => p.id === inId);
  if (!player) throw new Error('El jugador que entra no está en la plantilla.');
  if (prot.includes(inId) || wasStolen(state, inId)) throw new Error(`${player.name} ya está protegido.`);
  const s = clone(state);
  s.protected[teamId] = prot.map((id) => (id === outId ? inId : id));
  return s;
}

/** Errores que impiden lanzar el draft. */
export function setupErrors(state) {
  const errors = [];
  const teams = Object.values(state.teams).sort((a, b) => a.rank - b.rank);
  if (teams.length < 2) errors.push('Faltan plantillas: importa los datos de Biwenger.');
  for (const t of teams) {
    const prot = state.protected[t.id] || [];
    const need = Math.min(RULES.protectCount, t.players.length);
    if (prot.length !== need) errors.push(`${t.name}: tiene ${prot.length} protegidos y necesita ${need}.`);
    for (const id of prot) if (!t.players.some((p) => p.id === id)) errors.push(`${t.name}: un protegido no está en su plantilla.`);
  }
  return errors;
}

export function newState(teamsList, source = '') {
  const teams = {};
  for (const t of teamsList) {
    teams[String(t.id)] = {
      id: String(t.id),
      name: t.name,
      rank: Number(t.rank),
      players: t.players.map((p) => ({ id: String(p.id), name: p.name, pos: p.pos, club: p.club || '', value: Number(p.value) || null })),
    };
  }
  return {
    status: 'setup',
    source,
    teams,
    initialTeams: clone(teams),
    protected: {},
    order: buildOrder(teams),
    turn: 0,
    picks: [],
    turnStartedAt: null,
    startedAt: null,
    finishedAt: null,
  };
}

export function setProtected(state, teamId, playerIds) {
  if (state.status !== 'setup') throw new Error('Los protegidos solo se pueden cambiar antes de lanzar el draft.');
  const t = state.teams[teamId];
  if (!t) throw new Error('Mánager desconocido.');
  const ids = [...new Set(playerIds.map(String))];
  if (ids.length > RULES.protectCount) throw new Error(`Máximo ${RULES.protectCount} protegidos.`);
  for (const id of ids) if (!t.players.some((p) => p.id === id)) throw new Error('Ese jugador no está en la plantilla.');
  const s = clone(state);
  s.protected[teamId] = ids;
  return s;
}

export function startDraft(state, now = Date.now()) {
  if (state.status !== 'setup') throw new Error('El draft ya está lanzado.');
  const errs = setupErrors(state);
  if (errs.length) throw new Error(errs.join('\n'));
  const s = clone(state);
  s.order = buildOrder(s.teams);
  s.status = 'running';
  s.turn = 0;
  s.picks = [];
  s.startedAt = now;
  s.turnStartedAt = now;
  return s;
}

/** Vuelve a la fase de preparación con las plantillas originales (mantiene protegidos). */
export function resetDraft(state) {
  const s = clone(state);
  s.teams = clone(s.initialTeams);
  s.status = 'setup';
  s.turn = 0;
  s.picks = [];
  s.startedAt = s.turnStartedAt = s.finishedAt = null;
  return s;
}

/** Ganados y perdidos por mánager, para la liquidación que se hace fuera. */
export function summary(state) {
  const out = {};
  for (const t of Object.values(state.teams)) out[t.id] = { team: t, gained: [], lost: [] };
  for (const p of state.picks) {
    if (p.skipped) continue;
    out[p.by].gained.push({ player: p.player, from: p.from, n: p.n });
    out[p.from].lost.push({ player: p.player, to: p.by, n: p.n });
  }
  return Object.values(out).sort((a, b) => a.team.rank - b.team.rank);
}

export const money = (v) => (v == null ? '—' : `${(v / 1e6).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} M€`);
const sum = (list) => list.reduce((a, x) => a + (x.player.value || 0), 0);
/** Diferencia de valor: lo ganado menos lo perdido (positivo = se le carga, negativo = se le abona). */
export function balance(row) { return sum(row.gained) - sum(row.lost); }

export function summaryText(state) {
  const name = (id) => state.teams[id]?.name || id;
  const lines = ['🔁 DRAFT DE INVIERNO · UESITA', ''];
  lines.push('Robos:');
  for (const p of state.picks) {
    if (p.skipped) lines.push(`${p.n}. ${name(p.by)} — turno saltado`);
    else lines.push(`${p.n}. ${name(p.by)} roba a ${p.player.name} (${p.player.pos}, ${p.player.club}, ${money(p.player.value)}) de ${name(p.from)}`);
  }
  lines.push('', 'Balance por mánager:');
  for (const r of summary(state)) {
    const g = r.gained.map((x) => x.player.name).join(', ') || '—';
    const l = r.lost.map((x) => x.player.name).join(', ') || '—';
    const b = balance(r);
    lines.push(`• ${r.team.name}: gana ${g} · pierde ${l} · balance ${b > 0 ? '+' : ''}${money(b)}`);
  }
  return lines.join('\n');
}
