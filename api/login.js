import { handle, refs, runTx, checkPin, httpError } from '../lib/server.js';

// POST { teamId, pin } → { name }
export default (req, res) => handle(req, res, async ({ teamId, pin }) => {
  const { draft, secret } = refs();
  return runTx(async (tx) => {
    const [d, s] = await Promise.all([tx.get(draft), tx.get(secret)]);
    if (!d.exists) throw httpError(404, 'El draft todavía no está preparado.');
    const team = d.data().teams[String(teamId)];
    if (!team) throw httpError(404, 'Mánager desconocido.');
    const sec = s.exists ? s.data() : {};
    const error = checkPin(tx, secret, sec, 'team:' + teamId, (sec.pins || {})[teamId], pin);
    return error ? { error } : { name: team.name };
  });
});
