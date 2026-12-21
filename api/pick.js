import { handle, refs, runTx, checkPin, httpError } from '../lib/server.js';
import { applyPick } from '../public/engine.js';

// POST { teamId, pin, playerId } → { warning }
export default (req, res) => handle(req, res, async ({ teamId, pin, playerId }) => {
  const { draft, secret } = refs();
  return runTx(async (tx) => {
    const [d, s] = await Promise.all([tx.get(draft), tx.get(secret)]);
    if (!d.exists) throw httpError(404, 'El draft todavía no está preparado.');
    const sec = s.exists ? s.data() : {};
    const error = checkPin(tx, secret, sec, 'team:' + teamId, (sec.pins || {})[String(teamId)], pin);
    if (error) return { error };
    const next = applyPick(d.data(), String(teamId), String(playerId), Date.now());
    tx.set(draft, next);
    return { warning: next.picks.at(-1).warning || null };
  });
});
