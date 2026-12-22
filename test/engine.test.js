import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as E from '../public/engine.js';

const data = JSON.parse(fs.readFileSync(new URL('../data/biwenger-2026-12-21.json', import.meta.url)));
const byName = (s, n) => Object.values(s.teams).find((t) => t.name === n);

function ready() {
  let s = E.newState(data.teams, data.source);
  for (const t of Object.values(s.teams)) s = E.setProtected(s, t.id, t.players.slice(0, 5).map((p) => p.id));
  return E.startDraft(s, 1000);
}

test('orden serpiente: R1 del 12.º al 1.º, R2 del 1.º al 12.º', () => {
  const s = ready();
  const names = s.order.map((id) => s.teams[id].name);
  assert.equal(names.length, 24);
  assert.equal(names[0], 'Riki team');
  assert.equal(names[11], 'Coca Júniors');
  assert.equal(names[12], 'Coca Júniors');
  assert.equal(names[23], 'Riki team');
  assert.equal(names[2], 'CM Ripoll');
  assert.equal(names[3], 'Aston Birra FC');
});

test('no se puede lanzar sin 5 protegidos por mánager', () => {
  let s = E.newState(data.teams);
  assert.throws(() => E.startDraft(s), /necesita 5/);
  assert.throws(() => E.setProtected(s, byName(s, 'Killer').id, byName(s, 'Killer').players.slice(0, 6).map((p) => p.id)), /Máximo 5/);
});

test('turno, protegidos, propio jugador', () => {
  const s = ready();
  const riki = byName(s, 'Riki team');
  const coca = byName(s, 'Coca Júniors');
  assert.equal(E.validatePick(s, coca.id, riki.players[8].id).error, 'No es tu turno.');
  assert.match(E.validatePick(s, riki.id, coca.players[0].id).error, /protegido/);
  assert.match(E.validatePick(s, riki.id, riki.players[8].id).error, /tuyo/);
  assert.ok(E.validatePick(s, riki.id, coca.players[8].id).ok);
});

test('blindaje durante la ronda y robado queda protegido', () => {
  let s = ready();
  const riki = byName(s, 'Riki team');
  const desa = byName(s, 'AD DESA4TUNADOS');
  const coca = byName(s, 'Coca Júniors');
  const target = coca.players[8];
  s = E.applyPick(s, riki.id, target.id, 2000);
  assert.ok(s.teams[riki.id].players.some((p) => p.id === target.id));
  assert.ok(!s.teams[coca.id].players.some((p) => p.id === target.id));
  // Desa4tunados no puede robar a Coca (blindado) ni el jugador recién robado
  assert.match(E.validatePick(s, desa.id, coca.players[9].id).error, /blindado/);
  assert.match(E.validatePick(s, desa.id, target.id).error, /ya fue robado/);
  const opt = E.optionsFor(s, desa.id).find((o) => o.team.id === coca.id);
  assert.equal(opt.blocked, 'shielded');
  assert.equal(E.optionsFor(s, desa.id).find((o) => o.team.id === riki.id).players.find((p) => p.id === target.id).status, 'stolen');
});

test('el blindaje se levanta en la ronda 2 y Coca Júniors elige dos veces', () => {
  let s = ready();
  const coca = byName(s, 'Coca Júniors');
  const pau = byName(s, 'PauJantinaikos FC');
  // 11 primeros turnos roban todos a PauJantinaikos? No: blindado tras el primero. Roban a quien puedan.
  for (let i = 0; i < 11; i++) {
    const by = E.currentTurn(s).teamId;
    const opt = E.optionsFor(s, by).find((o) => o.available > 0 && o.team.id !== coca.id && o.team.id !== pau.id) || E.optionsFor(s, by).find((o) => o.available > 0);
    s = E.applyPick(s, by, opt.players.find((p) => p.status === 'available').id, 3000 + i);
  }
  assert.equal(E.currentTurn(s).teamId, coca.id);
  assert.equal(E.currentTurn(s).round, 1);
  const pauFree = s.teams[pau.id].players.find((p) => !E.isProtected(s, pau.id, p.id));
  s = E.applyPick(s, coca.id, pauFree.id, 5000);
  const ct = E.currentTurn(s);
  assert.equal(ct.teamId, coca.id);
  assert.equal(ct.round, 2);
  const pauFree2 = s.teams[pau.id].players.find((p) => !E.isProtected(s, pau.id, p.id));
  assert.ok(E.validatePick(s, coca.id, pauFree2.id).ok, 'en R2 se puede volver a robar al mismo rival');
  s = E.applyPick(s, coca.id, pauFree2.id, 6000);
  assert.equal(E.robCount(s, coca.id, pau.id), 2);
});

test('draft completo de 24 turnos, resumen y deshacer', () => {
  let s = ready();
  const sizesBefore = Object.values(s.teams).reduce((a, t) => a + t.players.length, 0);
  let guard = 0;
  while (s.status === 'running' && guard++ < 30) {
    const by = E.currentTurn(s).teamId;
    const opt = E.optionsFor(s, by).filter((o) => o.available > 0);
    assert.ok(opt.length, 'siempre hay alguna opción en una partida normal');
    const o = opt[guard % opt.length];
    s = E.applyPick(s, by, o.players.find((p) => p.status === 'available').id, 10000 + guard);
  }
  assert.equal(s.status, 'finished');
  assert.equal(s.picks.length, 24);
  assert.equal(Object.values(s.teams).reduce((a, t) => a + t.players.length, 0), sizesBefore);
  for (const r of E.summary(s)) assert.equal(r.gained.length, 2);
  assert.match(E.summaryText(s), /DRAFT DE INVIERNO/);
  // en cada ronda, nadie pierde más de un jugador
  for (const round of [1, 2]) {
    const victims = s.picks.filter((p) => p.round === round).map((p) => p.from);
    assert.equal(new Set(victims).size, victims.length);
  }
  const last = s.picks.at(-1);
  const u = E.undoLast(s, 99999);
  assert.equal(u.status, 'running');
  assert.equal(u.turn, 23);
  assert.ok(u.teams[last.from].players.some((p) => p.id === last.player.id));
  assert.ok(!u.teams[last.by].players.some((p) => p.id === last.player.id));
  assert.equal(u.turnStartedAt, last.turnStartedAt);
});

test('aviso de portero de otro club', () => {
  let s = ready();
  const riki = byName(s, 'Riki team'); // Unai Simón, Athletic
  const coca = byName(s, 'Coca Júniors');
  s = E.setProtected(E.resetDraft(s), coca.id, coca.players.filter((p) => p.pos !== 'PT').slice(0, 5).map((p) => p.id));
  s = E.startDraft(s, 1);
  const herrera = s.teams[coca.id].players.find((p) => p.pos === 'PT');
  const v = E.validatePick(s, riki.id, herrera.id);
  assert.ok(v.ok);
  assert.match(v.warning, /Osasuna.*Athletic/);
});

test('saltar turno (admin) y reset', () => {
  let s = ready();
  s = E.applySkip(s, 5);
  assert.equal(s.turn, 1);
  assert.ok(s.picks[0].skipped);
  const r = E.resetDraft(s);
  assert.equal(r.status, 'setup');
  assert.equal(r.picks.length, 0);
  assert.equal(Object.keys(r.protected).length, 12);
});

test('quitar un jugador vendido con el draft en marcha', () => {
  let s = ready();
  const riki = byName(s, 'Riki team').id, coca = byName(s, 'Coca Júniors').id;
  const stolen = s.teams[coca].players[8].id;
  s = E.applyPick(s, riki, stolen, 2000);
  for (const [team, name] of [['Aston Birra FC', 'Maffeo'], ['CM Ripoll', 'Eddahchouri']]) {
    const t = byName(s, team), p = t.players.find((x) => x.name.includes(name));
    assert.ok(p, name);
    const n = E.removePlayer(s, t.id, p.id);
    assert.equal(E.ownerOf(n, p.id), null);
    assert.equal(n.teams[t.id].players.length, t.players.length - 1);
    assert.deepEqual([n.turn, n.picks, n.turnStartedAt, n.status, n.order], [s.turn, s.picks, s.turnStartedAt, s.status, s.order]);
    assert.ok(!E.resetDraft(n).teams[t.id].players.some((x) => x.id === p.id));
    s = n;
  }
  assert.throws(() => E.removePlayer(s, riki, stolen), /ya fue robado/);
  assert.throws(() => E.removePlayer(s, coca, 'nope'), /no está en la plantilla/);
});

test('corregir un protegido con el draft en marcha', () => {
  const coca = byName(E.newState(data.teams), 'Coca Júniors');
  const id = (n) => coca.players.find((p) => p.name === n).id;
  const ivan = id('Iván Romero'), mole = id('Moleiro');
  let s = E.newState(data.teams);
  for (const t of Object.values(s.teams)) s = E.setProtected(s, t.id, t.players.slice(0, 5).map((p) => p.id));
  const rest = coca.players.map((p) => p.id).filter((x) => x !== ivan && x !== mole).slice(0, 4);
  s = E.startDraft(E.setProtected(s, coca.id, [ivan, ...rest]), 1000);
  const n = E.swapProtected(s, coca.id, ivan, mole);
  assert.deepEqual(n.protected[coca.id], [mole, ...rest]);
  assert.deepEqual({ ...n, protected: 0 }, { ...s, protected: 0 });
  assert.throws(() => E.swapProtected(n, coca.id, ivan, mole), /no está protegido/);
});
