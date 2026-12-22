// Dos "backends" con la misma interfaz:
//  - firebase: lee el estado en directo de Firestore y escribe a través de la API de Vercel.
//  - demo: todo en memoria (para ensayar o enseñar el diseño sin base de datos).
import * as E from './engine.js';

async function post(path, body, headers = {}) {
  const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  let j = null;
  try { j = await r.json(); } catch { /* respuesta vacía */ }
  if (!r.ok || !j || !j.ok) throw new Error((j && j.error) || `Error ${r.status}`);
  return j;
}

export async function firebaseBackend(cfg) {
  const V = '10.12.2';
  const { initializeApp } = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`);
  const { getFirestore, doc, onSnapshot } = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-firestore.js`);
  const A = await import(`https://www.gstatic.com/firebasejs/${V}/firebase-auth.js`);
  const app = initializeApp(cfg.firebase);
  const fs = getFirestore(app);
  const auth = A.getAuth(app);
  try { await A.setPersistence(auth, A.browserLocalPersistence); } catch { /* sin almacenamiento */ }
  const ref = doc(fs, 'drafts', cfg.draftId || 'uesita');
  const scoresRef = doc(fs, 'drafts', (cfg.draftId || 'uesita') + '-scores');
  const authHeaders = async () => (auth.currentUser ? { Authorization: 'Bearer ' + (await auth.currentUser.getIdToken()) } : {});
  return {
    kind: 'firebase',
    subscribe(cb, onError) {
      return onSnapshot(ref, (snap) => cb(snap.exists() ? snap.data() : null), (e) => onError && onError(e));
    },
    subscribeScores(cb) {
      return onSnapshot(scoresRef, (snap) => cb((snap.exists() && snap.data().best) || {}), () => cb({}));
    },
    score: async (teamId, pin, secs, hits) => post('/api/score', { teamId, pin, secs, hits }, await authHeaders()),
    onAuth(cb) { return A.onAuthStateChanged(auth, cb); },
    async googleLogin() {
      const provider = new A.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await A.signInWithPopup(auth, provider);
      try { return await post('/api/login', {}, await authHeaders()); }
      catch (e) { await A.signOut(auth); throw e; }
    },
    async logout() { try { await A.signOut(auth); } catch { /* */ } },
    login: (teamId, pin) => post('/api/login', { teamId, pin }),
    pick: async (teamId, pin, playerId) => post('/api/pick', { teamId, pin, playerId }, await authHeaders()),
    admin: (adminPin, action, payload = {}) => post('/api/admin', { adminPin, action, ...payload }),
  };
}

export function demoBackend(seed) {
  let state = seed.state;
  const pins = {};
  const emails = {};
  const scoreListeners = new Set();
  // Marcas de ejemplo para la demo
  const best = seed.scores || {};
  const listeners = new Set();
  const emit = () => listeners.forEach((cb) => cb(state));
  const wait = () => new Promise((r) => setTimeout(r, 180));
  return {
    kind: 'demo',
    subscribe(cb) { listeners.add(cb); setTimeout(() => cb(state), 0); return () => listeners.delete(cb); },
    onAuth() { return () => {}; },
    subscribeScores(cb) { scoreListeners.add(cb); setTimeout(() => cb({ ...best }), 0); return () => scoreListeners.delete(cb); },
    async score(teamId, _pin, secs, hits) {
      await wait();
      const prev = best[teamId];
      const record = !prev || secs < prev.secs || (secs === prev.secs && hits < prev.hits);
      best[teamId] = record ? { secs, hits, at: Date.now(), wins: (prev?.wins || 0) + 1 } : { ...prev, wins: prev.wins + 1 };
      scoreListeners.forEach((cb) => cb({ ...best }));
      return { record, best: best[teamId] };
    },
    async googleLogin() { throw new Error('En la demo se entra con PIN.'); },
    async logout() {},
    async login(teamId) { await wait(); return { teamId, name: state.teams[teamId].name }; },
    async pick(teamId, _pin, playerId) {
      await wait();
      state = E.applyPick(state, teamId, playerId, Date.now());
      emit();
      return { warning: state.picks.at(-1).warning };
    },
    async admin(_pin, action, p = {}) {
      await wait();
      const now = Date.now();
      switch (action) {
        case 'check': return { ready: !!state };
        case 'import': {
          const prev = state;
          state = E.newState(p.teams, p.source || '');
          for (const [tid, ids] of Object.entries(p.fresh ? {} : prev?.protected || {})) {
            if (!state.teams[tid]) continue;
            const keep = ids.filter((id) => state.teams[tid].players.some((x) => x.id === id));
            if (keep.length) state = E.setProtected(state, tid, keep);
          }
          break;
        }
        case 'protected': state = E.setProtected(state, String(p.teamId), p.playerIds || []); break;
        case 'start': state = E.startDraft(state, now); break;
        case 'undo': state = E.undoLast(state, now); break;
        case 'removePlayer': state = E.removePlayer(state, String(p.teamId), String(p.playerId)); break;
        case 'swapProtected': state = E.swapProtected(state, String(p.teamId), String(p.outId), String(p.inId)); break;
        case 'pick': state = E.applyPick(state, String(p.by), String(p.playerId), now); break;
        case 'skip': state = E.applySkip(state, now); break;
        case 'reset': state = E.resetDraft(state); break;
        case 'pins':
        case 'access':
          for (const tid of Object.keys(state.teams)) pins[tid] ||= String(Math.floor(Math.random() * 1e6)).padStart(6, '0');
          return { pins: { ...pins }, emails: { ...emails } };
        case 'setEmail': {
          const em = String(p.email || '').trim().toLowerCase();
          if (em) emails[p.teamId] = em; else delete emails[p.teamId];
          state = { ...state, google: Object.fromEntries(Object.keys(emails).map((t) => [t, true])) };
          emit();
          return { pins: { ...pins }, emails: { ...emails } };
        }
        case 'regenPin':
          pins[p.teamId] = String(Math.floor(Math.random() * 1e6)).padStart(6, '0');
          return { pins: { ...pins } };
        default: throw new Error('Acción desconocida.');
      }
      emit();
      return {};
    },
  };
}
