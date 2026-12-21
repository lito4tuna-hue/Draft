import { handle, refs, runTx, httpError, emailFromRequest, identify, DRAFT_ID, db } from '../lib/server.js';

// POST { secs, hits, teamId?, pin? } (+ token de Google) → guarda la mejor marca del mánager en el minijuego.
// Mejor marca = menos segundos; a igualdad, menos golpes.
export default (req, res) => handle(req, res, async (body, r) => {
  const email = await emailFromRequest(r);
  const secs = Math.round(Number(body.secs));
  const hits = Math.round(Number(body.hits));
  if (!Number.isFinite(secs) || secs < 2 || secs > 6 * 3600) throw httpError(400, 'Marca no válida.');
  if (!Number.isFinite(hits) || hits < 8 || hits > 2000) throw httpError(400, 'Marca no válida.');
  const { draft, secret } = refs();
  const scores = db().collection('drafts').doc(DRAFT_ID + '-scores');
  return runTx(async (tx) => {
    const [d, s, sc] = await Promise.all([tx.get(draft), tx.get(secret), tx.get(scores)]);
    if (!d.exists) throw httpError(404, 'El draft todavía no está preparado.');
    const who = identify(tx, secret, s.exists ? s.data() : {}, d.data(), email, body);
    if (who.error) return { error: who.error };
    const best = { ...((sc.exists && sc.data().best) || {}) };
    const prev = best[who.teamId];
    const better = !prev || secs < prev.secs || (secs === prev.secs && hits < prev.hits);
    best[who.teamId] = better
      ? { secs, hits, at: Date.now(), wins: (prev?.wins || 0) + 1 }
      : { ...prev, wins: (prev.wins || 0) + 1 };
    tx.set(scores, { best });
    return { record: better, best: best[who.teamId] };
  });
});
