import { start } from './app.js';
import { firebaseBackend, demoBackend } from './backend.js';
import { makeDemoState, demoScores } from './demo.js';
import { startParticles } from './particles.js';

// Flujo: pantalla de login → minijuego (hasta las 20:00 del 23) → draft.
// ?juego fuerza el minijuego; ?draft lo salta; #admin abre el panel de admin; ?demo usa datos de ejemplo.
const cfg = window.UESITA_CONFIG || {};
const wantDemo = new URLSearchParams(location.search).has('demo') || !cfg.firebase;

start(wantDemo
  ? fetch('./demo-data.json').then((r) => r.json()).then((data) => { const state = makeDemoState(data); return demoBackend({ state, scores: demoScores(state) }); })
  : firebaseBackend(cfg));
startParticles();
