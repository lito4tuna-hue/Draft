import * as E from './engine.js';

// Estado de ejemplo: protegidos de ejemplo y el draft ya empezado con 3 robos.
export function makeDemoState(data) {
  let s = E.newState(data.teams, data.source + ' · DEMO');
  for (const t of Object.values(s.teams)) s = E.setProtected(s, t.id, t.players.slice(0, 5).map((p) => p.id));
  const now = Date.now();
  s = E.startDraft(s, now - 41 * 60000);
  const steps = [[6, 34], [6 + 12, 23], [4, 14]]; // minutos que tardó cada uno
  let t = now - 41 * 60000;
  for (const [mins] of steps) {
    const by = E.currentTurn(s).teamId;
    const o = E.optionsFor(s, by).filter((x) => x.available > 0);
    const victim = o[(s.turn * 5) % o.length];
    t += mins * 60000;
    s = E.applyPick(s, by, victim.players.find((p) => p.status === 'available').id, t);
  }
  s.turnStartedAt = now - 7 * 60000 - 12000;
  return s;
}

export function demoScores(state) {
  const ids = Object.keys(state.teams);
  return { [ids[2]]: { secs: 19, hits: 15, wins: 3 }, [ids[6]]: { secs: 24, hits: 16, wins: 1 }, [ids[9]]: { secs: 31, hits: 18, wins: 2 } };
}
