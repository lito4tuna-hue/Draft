import { start } from './app.js';
import { firebaseBackend, demoBackend } from './backend.js';
import { makeDemoState } from './demo.js';
import { startParticles } from './particles.js';
import { startGame } from './game.js';

// Hasta el miércoles 23/12/2026 a las 20:00 (hora de Madrid) se enseña el minijuego.
export const DRAFT_AT = Date.UTC(2026, 11, 23, 19, 0, 0);

const cfg = window.UESITA_CONFIG || {};
const params = new URLSearchParams(location.search);
const wantDemo = params.has('demo') || !cfg.firebase;
const isAdmin = location.hash === '#admin';
// ?juego fuerza el minijuego; ?draft lo salta (para que el admin pueda revisar el draft antes).
const showGame = params.has('juego') || (!isAdmin && !params.has('draft') && Date.now() < DRAFT_AT);

function startDraft() {
  start(wantDemo
    ? fetch('./demo-data.json').then((r) => r.json()).then((data) => demoBackend({ state: makeDemoState(data) }))
    : firebaseBackend(cfg));
}

if (showGame) {
  startGame(document.getElementById('app'), { drawAt: DRAFT_AT, onTime: () => { if (!params.has('juego')) location.reload(); } });
  // Si alguien entra en el admin desde el juego, se carga la app.
  window.addEventListener('hashchange', () => { if (location.hash === '#admin') location.reload(); });
} else {
  startDraft();
}
startParticles();
