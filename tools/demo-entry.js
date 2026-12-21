import { start } from '../public/app.js';
import { demoBackend } from '../public/backend.js';
import { makeDemoState } from '../public/demo.js';
import { startParticles } from '../public/particles.js';
import data from '../data/biwenger-2026-12-21.json';
start(Promise.resolve(demoBackend({ state: makeDemoState(data) })));
startParticles();
