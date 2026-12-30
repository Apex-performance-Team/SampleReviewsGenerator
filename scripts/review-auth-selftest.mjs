import { strict as assert } from 'node:assert';
import { randomBytes, scryptSync } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { POST, GET } from '../app/login/route.js';
import { requireReviewAccess, signedIn, workerPost } from '../lib/review-auth.mjs';

const base = 'https://example.test';
const login = (params, origin = base) => POST(new Request(base + '/login', {
  method: 'POST', headers: { origin }, body: new URLSearchParams(params)
}));
const api = (path, headers = {}, method = 'GET') => new Request(base + path, { method, headers });
const username = 'fixture';
const password = randomBytes(24).toString('base64url');
const salt = randomBytes(16);
const hash = scryptSync(JSON.stringify([username, password]), salt, 32,
  { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 });
delete process.env.REVIEW_AUTH_V1;
assert.equal((await login({username,password})).status, 503);
assert.equal(requireReviewAccess(api('/api/review-runs')).status, 401);
process.env.REVIEW_AUTH_V1 = ['v1',salt.toString('hex'),hash.toString('hex'),randomBytes(32).toString('hex')].join('.');
assert.equal((await login({username,password},'https://other.example')).status, 403);
assert.equal((await login({username,password:'invalid'})).status, 401);
assert.equal((await login({username:'invalid',password})).status, 401);
const ok = await login({username,password});
assert.equal(ok.status,303);
assert.equal(ok.headers.get('location'),base+'/studio');
const cookie = ok.headers.get('set-cookie').split(';')[0];
assert.match(ok.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Lax/);
assert.equal(signedIn(new Headers({cookie})),true);
assert.equal(GET(api('/login',{cookie})).status,303);
assert.equal(requireReviewAccess(api('/api/review-runs',{cookie})),null);
assert.equal(requireReviewAccess(api('/api/review-runs',{cookie:cookie + '0'})).status,401);
assert.equal(requireReviewAccess(api('/api/review-runs',{cookie, origin:'https://other.example'},'POST')).status,403);
const now = Date.now;
Date.now = () => now() + 13 * 3600000;
assert.equal(requireReviewAccess(api('/api/review-runs',{cookie})).status,401);
Date.now = now;
const logout = await login({action:'logout'});
assert.equal(logout.headers.get('location'),base+'/login');
assert.match(logout.headers.get('set-cookie'),/Max-Age=0/);
const fetcher = globalThis.fetch;
globalThis.fetch = (url, options) => new Request(url, options);
for (const path of ['/api/generation-plan', '/api/generate', '/api/corpus-qa', '/api/scan',
  '/api/reference-scan', '/api/source-rewrite-simple', '/api/reference-enrich-marketplaces']) {
  const job = workerPost(path, {});
  assert.equal(requireReviewAccess(job),null);
  assert.equal(job.headers.has('cookie'),false);
  assert.equal(job.redirect,'error');
  assert.equal(requireReviewAccess(api('/api/review-runs',job.headers,'POST')).status,401);
  assert.equal(requireReviewAccess(api(path,job.headers,'GET')).status,401);
  if (path === '/api/reference-scan') assert.equal(requireReviewAccess(api(path+'-lens',job.headers,'POST')),null);
  Date.now = () => now() + 100000;
  assert.equal(requireReviewAccess(job).status,401);
  Date.now = now;
}
assert.throws(()=>workerPost('/api/review-runs',{}));
globalThis.fetch = fetcher;
const routes = readdirSync('app/api',{recursive:true}).filter(p=>p.endsWith('route.js'));
for (const file of routes) {
  const src = readFileSync('app/api/'+file,'utf8');
  if (file === 'lens-image/route.js') assert.match(src,/invalid_signature/);
  else if (file === 'reference-scan-lens/route.js') assert.match(src,/from '..\/reference-scan\/route'/);
  else {
    const handlers = src.match(/export async function (?:POST|GET|DELETE|PUT|PATCH)\(/g) || [];
    assert.ok(handlers.length,file);
    assert.equal(handlers.length,src.match(/const denied = requireReviewAccess\(req\);/g)?.length,file);
  }
}
for (let n=0;n<10;n++) await login({});
assert.equal((await login({})).status,429);
console.log('Passed session, login, sign-out, origin, rate limit, signed worker and '+routes.length+' route checks.');
