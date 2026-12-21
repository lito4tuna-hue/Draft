import { handle, refs, runTx, httpError, emailFromRequest, identify } from '../lib/server.js';

// POST { teamId, pin } o con cabecera Authorization: Bearer <token de Google> → { teamId, name }
export default (req, res) => handle(req, res, async (body, r) => {
  const email = await emailFromRequest(r);
  const { draft, secret } = refs();
  return runTx(async (tx) => {
    const [d, s] = await Promise.all([tx.get(draft), tx.get(secret)]);
    if (!d.exists) throw httpError(404, 'El draft todavía no está preparado.');
    const state = d.data();
    const who = identify(tx, secret, s.exists ? s.data() : {}, state, email, body);
    if (who.error) return { error: who.error };
    return { teamId: who.teamId, name: state.teams[who.teamId].name };
  });
});
