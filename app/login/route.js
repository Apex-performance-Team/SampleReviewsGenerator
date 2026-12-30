import { configured, credentialsMatch, sameOrigin, sessionCookie, signedIn } from '../../lib/review-auth.mjs';
import { publicRunRateLimit } from '../../lib/public-run-rate-limit.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = {
  'Cache-Control': 'private, no-store, max-age=0',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};

function redirect(req, path, cookie) {
  const out = new Headers({ ...headers, Location: new URL(path, req.url).href });
  if (cookie) out.append('Set-Cookie', cookie);
  if (path === '/login') {
    out.append('Set-Cookie', 'synthetic_review_credit_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0');
  }
  return new Response(null, { status: 303, headers: out });
}

function page(message = '', status = 200, extra = {}) {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sign in · Synthetic Review Lab</title>
<style>
*{box-sizing:border-box}
body{margin:0;color:#19202c;background:#f3f0e9;min-height:100vh;min-height:100svh;display:grid;place-items:center;padding:28px 18px;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
main{width:min(424px,100%);border:1px solid #dad5ca;border-radius:18px;background:#fffefa;box-shadow:0 20px 60px -30px #635c4e50}
header{display:flex;align-items:center;gap:12px;padding:24px 32px;border-bottom:1px solid #e7e2d9;font-weight:650;letter-spacing:-.03em}
header b{display:grid;place-items:center;width:38px;height:38px;background:#151e2c;color:#fffefa;border-radius:11px;font-size:14px}
form{padding:30px 32px 36px}
h1{font:normal 39px/1.05 Georgia,serif;letter-spacing:-1.5px;margin:0 0 10px}
p{font-size:14px;color:#596372;margin:0 0 26px}
label{display:block;margin:17px 0 7px;font-size:13px;font-weight:600}
input,button{font:inherit;font-size:16px;padding:12px 14px;width:100%;border:1px solid #cbc6bb;border-radius:9px;background:#fff;color:#161f2d}
:focus-visible{outline:3px solid #968265;outline-offset:3px}
button{display:flex;align-items:center;justify-content:space-between;padding:14px 17px;margin-top:26px;background:#151e2c;border-color:#151e2c;color:white;font-weight:600;font-size:15px;cursor:pointer}
button:hover{background:#304156}
[role=alert]{margin:14px 0 0;font-size:14px;color:#9d302c;line-height:1.4}
@media(max-width:450px){header{padding:20px 22px}form{padding:25px 22px 28px}}
</style></head>
<body><main>
<header><b aria-hidden="true">SR</b>Synthetic Review Lab</header>
<form method="post" action="/login">
<h1>Sign in</h1><p>Use your Sovereign username and password.</p>
<label for="username">Username</label>
<input id="username" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="100" required>
<label for="password">Password</label>
<input id="password" type="password" name="password" autocomplete="current-password" maxlength="256" required>
${message ? '<div role="alert">' + message + '</div>' : ''}
<button type="submit">Sign in <span aria-hidden="true">→</span></button>
</form></main></body></html>`;
  return new Response(html, { status, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8', ...extra } });
}

export function GET(req) {
  return signedIn(req.headers) ? redirect(req, '/studio') : page();
}

export async function POST(req) {
  if (!sameOrigin(req)) return page('Reopen the sign-in page and try again.', 403);
  if (Number(req.headers.get('content-length')) > 4096 ||
      !/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers.get('content-type') || '')) {
    return page('Use the sign-in form to continue.', 400);
  }
  const fields = new URLSearchParams(await req.text());
  if (fields.get('action') === 'logout') return redirect(req, '/login', sessionCookie(true));

  const limited = publicRunRateLimit(req, { label: 'review-login', limit: 10, windowMs: 10 * 60 * 1000 });
  if (limited) return page('Too many attempts. Wait a few minutes and try again.', 429,
    { 'Retry-After': limited.headers.get('retry-after') || '600' });
  if (!configured()) return page('Sign-in is temporarily unavailable.', 503);
  if (!await credentialsMatch(fields.get('username'), fields.get('password'))) {
    return page('Incorrect username or password. Try again.', 401);
  }
  return redirect(req, '/studio', sessionCookie());
}
