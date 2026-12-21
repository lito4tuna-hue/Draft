import { start } from './app.js';
import { firebaseBackend, demoBackend } from './backend.js';
import { makeDemoState } from './demo.js';
import { startParticles } from './particles.js';

const cfg = window.UESITA_CONFIG || {};
const wantDemo = new URLSearchParams(location.search).has('demo') || !cfg.firebase;

start(wantDemo
  ? fetch('./demo-data.json').then((r) => r.json()).then((data) => demoBackend({ state: makeDemoState(data) }))
  : firebaseBackend(cfg));

startParticles();
