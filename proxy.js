import { NextResponse } from 'next/server';
import { requireReviewAccess } from './lib/review-auth.mjs';

export function proxy(request) {
  const url = request.nextUrl.clone();
  const path = url.pathname;
  if (path === '/login' || path.startsWith('/_next/static/')) return NextResponse.next();
  // Workflow DevKit validates its own Vercel queue deliveries. The image
  // relay checks a separate signature before serving a single raster image.
  if (request.method === 'POST' && /^\/\.well-known\/workflow\/v1\/(flow|step)$/.test(path)) return NextResponse.next();
  if (path === '/api/lens-image' && request.method === 'GET' && url.searchParams.has('s')) return NextResponse.next();
  const denied = requireReviewAccess(request);
  if (denied) {
    if (path.startsWith('/api/') || !['GET', 'HEAD'].includes(request.method)) return denied;
    return NextResponse.redirect(new URL('/login', request.url), {
      status: 303, headers: { 'Cache-Control': 'private, no-store' }
    });
  }
  const rewrite = path === '/api/reference-scan';
  if (rewrite) url.pathname = '/api/reference-scan-lens';
  const response = rewrite ? NextResponse.rewrite(url) : NextResponse.next();
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  response.headers.set('X-Frame-Options', 'DENY');
  return response;
}
