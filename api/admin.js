import { handle, refs, runTx, checkPin, httpError, newPin } from '../lib/server.js';
import * as E from '../public/engine.js';

// POST { adminPin, action, ...payload }
// action: check | import | protected | start | undo | skip | pick | removePlayer | swapProtected | reset | pins | access | regenPin | setEmail
export default (req, res) => handle(req, res, async (body) => {
  const { adminPin, action } = body;
  if (!process.env.ADMIN_PIN) throw httpError(500, 'Falta la variable ADMIN_PIN en Vercel.');
  const { draft, secret } = refs();
  return runTx(async (tx) => {
    const [d, s] = await Promise.all([tx.get(draft), tx.get(secret)]);
    const sec = s.exists ? s.data() : {};
    const error = checkPin(tx, secret, sec, 'admin', process.env.ADMIN_PIN, adminPin);
    if (error) return { error };
    const state = d.exists ? d.data() : null;
    const need = () => { if (!state) throw httpError(400, 'Primero importa las plantillas.'); return state; };
    const now = Date.now();

    switch (action) {
      case 'check':
        return { ready: !!state };

      case 'import': {
        if (state && state.status !== 'setup') throw httpError(400, 'Solo se puede importar antes de lanzar el draft (o tras reiniciarlo).');
        const teams = body.teams;
        if (!Array.isArray(teams) || teams.length < 2) throw httpError(400, 'JSON de importación no válido.');
        let next = E.newState(teams, String(body.source || ''));
        // Conserva protegidos que sigan existiendo en la plantilla.
        if (state && !body.fresh) for (const [tid, ids] of Object.entries(state.protected || {})) {
          if (!next.teams[tid]) continue;
          const keep = ids.filter((id) => next.teams[tid].players.some((p) => p.id === id));
          if (keep.length) next = E.setProtected(next, tid, keep);
        }
        next.google = Object.fromEntries(Object.keys(sec.emails || {}).filter((t) => next.teams[t]).map((t) => [t, true]));
        tx.set(draft, next);
        const pins = { ...(sec.pins || {}) };
        for (const tid of Object.keys(next.teams)) if (!pins[tid]) pins[tid] = newPin();
        for (const tid of Object.keys(pins)) if (!next.teams[tid]) delete pins[tid];
        tx.set(secret, { pins }, { merge: true });
        return { teams: Object.keys(next.teams).length };
      }

      case 'protected':
        tx.set(draft, E.setProtected(need(), String(body.teamId), body.playerIds || []));
        return {};

      case 'start':
        tx.set(draft, E.startDraft(need(), now));
        return {};

      case 'undo':
        tx.set(draft, E.undoLast(need(), now));
        return {};

      case 'skip':
        tx.set(draft, E.applySkip(need(), now));
        return {};

      case 'pick': {
        // Elegir en nombre del mánager al que le toca. `by` evita aplicarlo a otro turno si el draft ha avanzado.
        const st = need();
        const ct = E.currentTurn(st);
        if (!ct || ct.teamId !== String(body.by) || ct.number !== Number(body.turn)) throw httpError(409, 'El turno ha cambiado. Revisa quién elige ahora.');
        tx.set(draft, E.applyPick(st, ct.teamId, String(body.playerId), now));
        return {};
      }

      case 'removePlayer':
        tx.set(draft, E.removePlayer(need(), String(body.teamId), String(body.playerId)));
        return {};

      case 'swapProtected':
        tx.set(draft, E.swapProtected(need(), String(body.teamId), String(body.outId), String(body.inId)));
        return {};

      case 'reset':
        tx.set(draft, E.resetDraft(need()));
        return {};

      case 'pins':
        return { pins: sec.pins || {} };

      case 'refreshValues': {
        const st = need();
        const r = await fetch('https://cf.biwenger.com/api/v2/competitions/la-liga/data?lang=es&score=5');
        if (!r.ok) throw httpError(502, 'No se ha podido leer Biwenger.');
        const P = (await r.json()).data.players;
        let changed = 0;
        const upd = (teams) => { for (const t of Object.values(teams || {})) for (const pl of t.players) { const v = P[pl.id]?.price; if (v != null && v !== pl.value) { pl.value = v; changed++; } } };
        const next = JSON.parse(JSON.stringify(st));
        upd(next.teams); upd(next.initialTeams);
        for (const pk of next.picks || []) { const v = P[pk.player?.id]?.price; if (v != null) pk.player.value = v; }
        next.valuesAt = now;
        tx.set(draft, next);
        return { changed };
      }

      case 'access':
        return { pins: sec.pins || {}, emails: sec.emails || {} };

      case 'setEmail': {
        const st = need();
        const tid = String(body.teamId);
        if (!st.teams[tid]) throw httpError(404, 'Mánager desconocido.');
        const email = String(body.email || '').trim().toLowerCase();
        if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw httpError(400, 'Ese email no parece válido.');
        const emails = { ...(sec.emails || {}) };
        if (email) {
          const other = Object.keys(emails).find((k) => k !== tid && emails[k] === email);
          if (other) throw httpError(400, `Ese email ya está asignado a ${st.teams[other]?.name || 'otro mánager'}.`);
          emails[tid] = email;
        } else delete emails[tid];
        tx.set(secret, { ...sec, emails, fails: { ...(sec.fails || {}), admin: { count: 0, until: 0 } } });   // documento entero: así se pueden borrar emails
        tx.set(draft, { ...st, google: Object.fromEntries(Object.keys(emails).filter((t) => st.teams[t]).map((t) => [t, true])) });
        return { emails, pins: sec.pins || {} };
      }

      case 'regenPin': {
        const tid = String(body.teamId);
        if (!need().teams[tid]) throw httpError(404, 'Mánager desconocido.');
        const pins = { ...(sec.pins || {}), [tid]: newPin() };
        tx.set(secret, { pins }, { merge: true });
        return { pins };
      }

      default:
        throw httpError(400, 'Acción desconocida.');
    }
  });
});
