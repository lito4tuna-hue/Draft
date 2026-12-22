import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { __setDbForTests, __setAuthForTests } from '../lib/server.js';
import login from '../api/login.js';
import pick from '../api/pick.js';
import admin from '../api/admin.js';

// Firestore falso con transacciones (copia profunda al leer y escribir, como el real).
function fakeDb() {
  const data = new Map();
  const cp = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));
  const ref = (path) => ({ path });
  const api = {
    data,
    collection: (c) => ({ doc: (d) => ref(`${c}/${d}`) }),
    async runTransaction(fn) {
      const writes = [];
      const tx = {
        get: async (r) => ({ exists: data.has(r.path), data: () => cp(data.get(r.path)) }),
        set: (r, v, opt) => writes.push([r.path, cp(v), opt]),
      };
      const out = await fn(tx);
      for (const [p, v, opt] of writes) data.set(p, opt?.merge ? { ...(data.get(p) || {}), ...v } : v);
      return out;
    },
  };
  return api;
}
const call = async (h, body) => {
  let status = 0, json = null;
  const res = { setHeader() {}, status(s) { status = s; return this; }, json(j) { json = j; } };
  await h({ method: 'POST', body }, res);
  return { status, ...json };
};

const data = JSON.parse(fs.readFileSync(new URL('../data/biwenger-2026-12-21.json', import.meta.url)));

test('flujo completo por la API', async () => {
  process.env.ADMIN_PIN = '4321';
  const db = fakeDb();
  __setDbForTests(db);
  assert.equal((await call(admin, { adminPin: 'x', action: 'check' })).status, 401);
  assert.equal((await call(admin, { adminPin: '4321', action: 'import', teams: data.teams, source: 't' })).ok, true);
  const { pins } = await call(admin, { adminPin: '4321', action: 'pins' });
  assert.equal(Object.keys(pins).length, 12);
  assert.ok(Object.values(pins).every((p) => /^\d{6}$/.test(p)));
  assert.match((await call(admin, { adminPin: '4321', action: 'start' })).error, /necesita 5/);
  for (const t of data.teams) await call(admin, { adminPin: '4321', action: 'protected', teamId: t.id, playerIds: t.players.slice(0, 5).map((p) => p.id) });
  assert.equal((await call(admin, { adminPin: '4321', action: 'start' })).ok, true);

  const riki = '9894335', coca = '7759972';
  assert.equal((await call(login, { teamId: riki, pin: pins[riki] })).name, 'Riki team');
  // PIN malo
  const bad = await call(pick, { teamId: riki, pin: '000000', playerId: data.teams[0].players[8].id });
  assert.equal(bad.status, 401);
  // no es su turno
  assert.match((await call(pick, { teamId: coca, pin: pins[coca], playerId: data.teams[11].players[8].id })).error, /No es tu turno/);
  // robo válido
  const ok = await call(pick, { teamId: riki, pin: pins[riki], playerId: data.teams[0].players[8].id });
  assert.equal(ok.ok, true);
  const st = db.data.get('drafts/uesita');
  assert.equal(st.turn, 1);
  assert.equal(st.picks[0].from, coca);
  // el estado público no contiene PINs
  assert.ok(!JSON.stringify(st).includes(pins[riki]));
  // deshacer
  assert.equal((await call(admin, { adminPin: '4321', action: 'undo' })).ok, true);
  assert.equal(db.data.get('drafts/uesita').turn, 0);
});

test('bloqueo tras 5 PIN incorrectos', async () => {
  process.env.ADMIN_PIN = '4321';
  const db = fakeDb();
  __setDbForTests(db);
  await call(admin, { adminPin: '4321', action: 'import', teams: data.teams });
  const id = data.teams[0].id;
  for (let i = 0; i < 5; i++) assert.equal((await call(login, { teamId: id, pin: 'nope' })).status, 401);
  const { pins } = await call(admin, { adminPin: '4321', action: 'pins' });
  const r = await call(login, { teamId: id, pin: pins[id] });
  assert.equal(r.status, 429);
});

test('reimportar con fresh borra protegidos', async () => {
  process.env.ADMIN_PIN = '4321';
  const db = fakeDb();
  __setDbForTests(db);
  await call(admin, { adminPin: '4321', action: 'import', teams: data.teams });
  const t = data.teams[0];
  await call(admin, { adminPin: '4321', action: 'protected', teamId: t.id, playerIds: t.players.slice(0, 5).map((p) => p.id) });
  await call(admin, { adminPin: '4321', action: 'import', teams: data.teams });
  assert.equal(db.data.get('drafts/uesita').protected[t.id].length, 5);
  await call(admin, { adminPin: '4321', action: 'import', teams: data.teams, fresh: true });
  assert.equal(db.data.get('drafts/uesita').protected[t.id], undefined);
});

test('acceso con Google: email asignado entra, PIN deja de valer', async () => {
  process.env.ADMIN_PIN = '4321';
  const db = fakeDb();
  __setDbForTests(db);
  __setAuthForTests({ verifyIdToken: async (t) => (t === 'tok-pau' ? { email: 'Bobe1018@gmail.com', email_verified: true } : t === 'tok-otro' ? { email: 'nadie@gmail.com', email_verified: true } : Promise.reject(new Error('bad'))) });
  const callH = async (h, body, token) => {
    let status = 0, json = null;
    const res = { setHeader() {}, status(s) { status = s; return this; }, json(j) { json = j; } };
    await h({ method: 'POST', body, headers: token ? { authorization: 'Bearer ' + token } : {} }, res);
    return { status, ...json };
  };
  await callH(admin, { adminPin: '4321', action: 'import', teams: data.teams });
  const pau = '6897569';
  const r1 = await callH(admin, { adminPin: '4321', action: 'setEmail', teamId: pau, email: 'BOBE1018@gmail.com ' });
  assert.equal(r1.emails[pau], 'bobe1018@gmail.com');
  assert.equal(db.data.get('drafts/uesita').google[pau], true);
  assert.ok(!JSON.stringify(db.data.get('drafts/uesita')).includes('bobe1018'), 'el email no se publica');
  const { pins } = await callH(admin, { adminPin: '4321', action: 'access' });
  assert.equal((await callH(login, { teamId: pau, pin: pins[pau] })).status, 403);
  const g = await callH(login, {}, 'tok-pau');
  assert.equal(g.teamId, pau);
  assert.equal((await callH(login, {}, 'tok-otro')).status, 403);
  assert.equal((await callH(login, {}, 'tok-malo')).status, 401);
  // email repetido
  assert.match((await callH(admin, { adminPin: '4321', action: 'setEmail', teamId: '5167986', email: 'bobe1018@gmail.com' })).error, /ya está asignado/);
  // robo con Google en su turno
  for (const t of data.teams) await callH(admin, { adminPin: '4321', action: 'protected', teamId: t.id, playerIds: t.players.slice(0, 5).map((p) => p.id) });
  await callH(admin, { adminPin: '4321', action: 'start' });
  let st = db.data.get('drafts/uesita');
  while (st.order[st.turn] !== pau) { await callH(admin, { adminPin: '4321', action: 'skip' }); st = db.data.get('drafts/uesita'); }
  const victim = data.teams.find((t) => t.id === '9894335');
  const ok = await callH(pick, { playerId: victim.players[8].id }, 'tok-pau');
  assert.equal(ok.ok, true);
  // quitar el email vuelve al PIN
  await callH(admin, { adminPin: '4321', action: 'setEmail', teamId: pau, email: '' });
  assert.equal(db.data.get('drafts/uesita').google[pau], undefined);
  assert.equal((await callH(login, { teamId: pau, pin: pins[pau] })).ok, true);
});

test('el admin elige en nombre del mánager al que le toca', async () => {
  process.env.ADMIN_PIN = '4321';
  const db = fakeDb();
  __setDbForTests(db);
  await call(admin, { adminPin: '4321', action: 'import', teams: data.teams });
  for (const t of data.teams) await call(admin, { adminPin: '4321', action: 'protected', teamId: t.id, playerIds: t.players.slice(0, 5).map((p) => p.id) });
  await call(admin, { adminPin: '4321', action: 'start' });
  const st = db.data.get('drafts/uesita');
  const by = st.order[0], v = data.teams.find((t) => t.id !== by);
  const go = (x) => call(admin, { adminPin: '4321', action: 'pick', by, turn: 1, playerId: v.players[8].id, ...x });
  assert.ok((await go({ adminPin: '0000' })).error);
  assert.equal((await go({ turn: 2 })).status, 409);
  assert.match((await go({ playerId: v.players[0].id })).error, /protegido/);
  assert.equal((await go({})).ok, true);
  const n = db.data.get('drafts/uesita');
  assert.equal(n.turn, 1);
  assert.equal(n.picks[0].by, by);
  assert.ok(n.teams[by].players.some((p) => p.id === v.players[8].id));
  assert.equal((await go({})).status, 409);
});

test('ranking del minijuego: guarda la mejor marca de cada mánager', async () => {
  process.env.ADMIN_PIN = '4321';
  const db = fakeDb();
  __setDbForTests(db);
  const { default: score } = await import('../api/score.js');
  await call(admin, { adminPin: '4321', action: 'import', teams: data.teams });
  const { pins } = await call(admin, { adminPin: '4321', action: 'access' });
  const t = data.teams[0].id;
  assert.equal((await call(score, { teamId: t, pin: pins[t], secs: 1, hits: 10 })).status, 400);
  const a = await call(score, { teamId: t, pin: pins[t], secs: 20, hits: 14 });
  assert.equal(a.record, true);
  const b = await call(score, { teamId: t, pin: pins[t], secs: 25, hits: 12 });
  assert.equal(b.record, false);
  const c = await call(score, { teamId: t, pin: pins[t], secs: 12, hits: 15 });
  assert.equal(c.record, true);
  const best = db.data.get('drafts/uesita-scores').best[t];
  assert.equal(best.secs, 12);
  assert.equal(best.wins, 3);
  assert.equal((await call(score, { teamId: t, pin: '000000', secs: 5, hits: 10 })).status, 401);
});
