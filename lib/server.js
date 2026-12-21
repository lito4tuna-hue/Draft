// Utilidades de servidor: Firebase Admin, PINs y respuestas JSON.
import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import crypto from 'node:crypto';

export const DRAFT_ID = process.env.DRAFT_ID || 'uesita';
const MAX_FAILS = 5;
const LOCK_MS = 60_000;

let _db;
export function db() {
  if (_db) return _db;
  if (!getApps().length) {
    let raw = process.env.FIREBASE_SERVICE_ACCOUNT || '';
    if (raw && !raw.trim().startsWith('{')) raw = Buffer.from(raw, 'base64').toString('utf8');
    if (!raw) throw new Error('Falta la variable FIREBASE_SERVICE_ACCOUNT en Vercel.');
    initializeApp({ credential: cert(JSON.parse(raw)) });
  }
  _db = getFirestore();
  _db.settings({ ignoreUndefinedProperties: true });
  return _db;
}

/** Solo para tests: inyecta una base de datos falsa. */
export function __setDbForTests(fake) { _db = fake; }

export const refs = () => ({
  draft: db().collection('drafts').doc(DRAFT_ID),
  secret: db().collection('private').doc(DRAFT_ID),
});

export function newPin() {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

export function safeEqual(a, b) {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/**
 * Comprueba un PIN dentro de una transacción, con bloqueo de 1 minuto tras 5 fallos.
 * Devuelve un error (sin lanzarlo) para que el contador de fallos se guarde al confirmar
 * la transacción; quien llama debe devolverlo y lanzarlo fuera.
 */
export function checkPin(tx, secretRef, secret, key, expected, given) {
  const now = Date.now();
  const fails = { ...(secret.fails || {}) };
  const f = { count: 0, until: 0, ...(fails[key] || {}) };
  if (f.until > now) return httpError(429, 'Demasiados intentos. Espera un minuto.');
  if (!expected || !safeEqual(expected, given)) {
    f.count += 1;
    if (f.count >= MAX_FAILS) { f.count = 0; f.until = now + LOCK_MS; }
    fails[key] = f;
    tx.set(secretRef, { fails }, { merge: true });
    return httpError(401, 'PIN incorrecto.');
  }
  if (f.count || f.until) { fails[key] = { count: 0, until: 0 }; tx.set(secretRef, { fails }, { merge: true }); }
  return null;
}

/** Ejecuta una transacción; si devuelve { error }, lo lanza tras confirmar. */
export async function runTx(fn) {
  const out = await db().runTransaction(fn);
  if (out && out.error) throw out.error;
  return out || {};
}

export function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

let _auth;
/** Solo para tests: verificador de tokens falso. */
export function __setAuthForTests(fake) { _auth = fake; }

/** Email (en minúsculas) de la cuenta de Google con la que viene firmada la petición, o null si viene sin token. */
export async function emailFromRequest(req) {
  const h = (req.headers && (req.headers.authorization || req.headers.Authorization)) || '';
  if (!h.startsWith('Bearer ')) return null;
  if (!_auth) { db(); _auth = getAuth(); }
  let t;
  try { t = await _auth.verifyIdToken(h.slice(7)); } catch { throw httpError(401, 'Tu sesión de Google ha caducado. Vuelve a entrar.'); }
  if (!t.email || t.email_verified === false) throw httpError(401, 'Tu cuenta de Google no tiene un email verificado.');
  return String(t.email).toLowerCase();
}

/**
 * Identifica al mánager dentro de una transacción: con Google (por su email asignado)
 * o con PIN, solo si a ese equipo no se le ha asignado un email.
 * Devuelve { teamId } o { error } (sin lanzar, para que se guarde el contador de fallos).
 */
export function identify(tx, secretRef, sec, state, email, body) {
  const emails = sec.emails || {};
  if (email) {
    const teamId = Object.keys(emails).find((k) => emails[k] === email);
    if (!teamId || !state.teams[teamId]) return { error: httpError(403, `La cuenta ${email} no está asignada a ningún mánager. Pídele al admin que la añada.`) };
    return { teamId };
  }
  const teamId = String(body.teamId || '');
  if (!state.teams[teamId]) return { error: httpError(404, 'Mánager desconocido.') };
  if (emails[teamId]) return { error: httpError(403, `${state.teams[teamId].name} entra con su cuenta de Google.`) };
  const error = checkPin(tx, secretRef, sec, 'team:' + teamId, (sec.pins || {})[teamId], body.pin);
  return error ? { error } : { teamId };
}

export async function handle(req, res, fn) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Método no permitido.' });
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const out = await fn(body, req);
    res.status(200).json({ ok: true, ...out });
  } catch (e) {
    const status = e.status || (e.message && !e.code ? 400 : 500);
    if (status >= 500) console.error(e);
    res.status(status).json({ ok: false, error: e.message || 'Error inesperado.' });
  }
}
