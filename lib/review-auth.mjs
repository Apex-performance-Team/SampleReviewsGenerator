import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const COOKIE = '__Host-review_session';
const SESSION_SECONDS = 12 * 60 * 60;
const WORKER_SECONDS = 90;
const origin = 'https://synthetic-review-lab.vercel.app';
const workerPaths = new Set([
  '/api/scan', '/api/generation-plan', '/api/generate', '/api/corpus-qa',
  '/api/reference-scan', '/api/reference-enrich-marketplaces', '/api/source-rewrite-simple',
]);

function config() {
  const raw = process.env.REVIEW_AUTH_V1 || '';
  if (!/^v1\.[a-f0-9]{32}\.[a-f0-9]{64}\.[a-f0-9]{64}$/.test(raw)) return null;
  const [, salt, verifier, signingKey] = raw.split('.');
  return { salt, verifier, key: Buffer.from(signingKey, 'hex') };
}

export function configured() { return Boolean(config()); }

export async function credentialsMatch(username, password) {
  const cfg = config();
  if (!cfg || typeof username !== 'string' || typeof password !== 'string' ||
      !username.trim() || !password || username.length > 100 || password.length > 256) return false;
  const pair = JSON.stringify([username.trim(), password]);
  const digest = await derive(pair, Buffer.from(cfg.salt, 'hex'), 32,
    { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
  return timingSafeEqual(digest, Buffer.from(cfg.verifier, 'hex'));
}

function sign(scope, lifetime) {
  const cfg = config();
  if (!cfg) throw Error('Sign-in is not configured.');
  const token = (Math.floor(Date.now() / 1000) + lifetime) + '.' + randomBytes(16).toString('hex');
  const signature = createHmac('sha256', cfg.key).update(scope + ':' + token).digest('hex');
  return token + '.' + signature;
}

function valid(token, scope, lifetime) {
  if (!token || !/^\d{10}\.[a-f0-9]{32}\.[a-f0-9]{64}$/.test(token)) return false;
  const cfg = config();
  if (!cfg) return false;
  const [expiry, nonce, signature] = token.split('.');
  const remaining = Number(expiry) - Math.floor(Date.now() / 1000);
  if (remaining <= 0 || remaining > lifetime) return false;
  const expected = createHmac('sha256', cfg.key).update(scope + ':' + expiry + '.' + nonce).digest();
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}

export function sessionCookie(clear = false) {
  const value = clear ? '' : sign('session', SESSION_SECONDS);
  return COOKIE + '=' + value + '; Path=/; Max-Age=' + (clear ? 0 : SESSION_SECONDS) +
    '; HttpOnly; Secure; SameSite=Lax';
}

export function signedIn(headers) {
  const part = (headers.get('cookie') || '').split(';').map(v => v.trim()).find(v => v.startsWith(COOKIE + '='));
  return valid(part?.slice(COOKIE.length + 1), 'session', SESSION_SECONDS);
}

export function sameOrigin(req) {
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') return false;
  const source = req.headers.get('origin');
  if (!source) return true;
  const url = new URL(req.url);
  const expected = (process.env.VERCEL ? 'https:' : url.protocol) + '//' + (req.headers.get('host') || url.host);
  return source === expected;
}

function workerScope(method, path) {
  // The existing Next.js rewrite aliases the same source scan handler.
  if (path === '/api/reference-scan-lens') path = '/api/reference-scan';
  return method === 'POST' && workerPaths.has(path) ? 'worker:POST:' + path : null;
}

export function requireReviewAccess(req) {
  const method = req.method;
  const scope = workerScope(method, new URL(req.url).pathname);
  if (scope && valid(req.headers.get('x-review-worker'), scope, WORKER_SECONDS)) return null;
  const authed = signedIn(req.headers);
  if (authed && (method === 'GET' || method === 'HEAD' || sameOrigin(req))) return null;
  return Response.json({ error: authed ? 'Request origin rejected.' : 'Sign in required.' },
    { status: authed ? 403 : 401, headers: { 'Cache-Control': 'private, no-store', 'Vary': 'Cookie' } });
}

// Only the server issues worker signatures. Never trust a submitted Host or
// redirect target with a token. Never forward the browser's session to a job.
export function workerPost(path, body, options = {}) {
  const scope = workerScope('POST', path);
  if (!scope) throw Error('Unsupported worker operation.');
  const base = process.env.VERCEL_ENV === 'production' ? origin :
    process.env.VERCEL_URL ? 'https://' + process.env.VERCEL_URL : 'http://localhost:' + (process.env.PORT || 3000);
  return fetch(base + path, {
    method: 'POST', cache: 'no-store', redirect: 'error', signal: options.signal,
    headers: { 'content-type': 'application/json', 'x-review-worker': sign(scope, WORKER_SECONDS),
      ...(options.selftest ? { 'x-reference-selftest': '1' } : {}) },
    body: JSON.stringify(body),
  });
}
