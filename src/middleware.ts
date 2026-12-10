import { NextResponse, type NextRequest } from 'next/server';

import { COOKIE_ACCESS, COOKIE_REFRESH, COOKIE_SEEN, decodeClaims, idleExpired } from '@/lib/ops/session';

/**
 * Every console request:
 *   - no session -> /login
 *   - idle for 12 h -> signed out (/login?reason=idle)
 *   - access token about to expire -> refreshed quietly
 *   - otherwise the "last seen" clock moves to now.
 * Page-level checks (aal2, admin_users role) happen in requireOps().
 */
const PUBLIC = [/^\/login(\/|$)/, /^\/api\/webhooks\//, /^\/api\/ops\/push$/, /^\/forbidden$/, /^\/manifest\.webmanifest$/, /^\/sw\.js$/, /^\/icon/, /^\/favicon/];

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (PUBLIC.some((re) => re.test(pathname))) return NextResponse.next();

  // Local screenshot mode: never on Vercel, only on localhost.
  const host = (request.headers.get('host') ?? '').split(':')[0];
  if (!process.env.VERCEL && process.env.OPS_LOCAL_PREVIEW === '1' && (host === 'localhost' || host === '127.0.0.1')) {
    return NextResponse.next();
  }

  const access = request.cookies.get(COOKIE_ACCESS)?.value;
  const refresh = request.cookies.get(COOKIE_REFRESH)?.value;
  const toLogin = (reason?: string) => {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.search = `?next=${encodeURIComponent(pathname + search)}${reason ? `&reason=${reason}` : ''}`;
    const res = NextResponse.redirect(url);
    for (const c of [COOKIE_ACCESS, COOKIE_REFRESH, COOKIE_SEEN]) res.cookies.delete(c);
    return res;
  };

  if (!access || !refresh) return toLogin();
  if (idleExpired(request.cookies.get(COOKIE_SEEN)?.value)) return toLogin('idle');

  const res = NextResponse.next();
  const secure = request.nextUrl.protocol === 'https:' || request.headers.get('x-forwarded-proto') === 'https';
  const base = { httpOnly: true, sameSite: 'lax' as const, secure, path: '/' };

  const exp = decodeClaims(access)?.exp ?? 0;
  if (exp * 1000 - Date.now() < 120_000) {
    const r = await fetch(`${process.env.SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { apikey: process.env.SUPABASE_ANON_KEY ?? '', 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refresh }),
    }).catch(() => null);
    if (!r || !r.ok) return toLogin('expired');
    const s = (await r.json()) as { access_token: string; refresh_token: string };
    res.cookies.set(COOKIE_ACCESS, s.access_token, { ...base, maxAge: 60 * 60 * 12 });
    res.cookies.set(COOKIE_REFRESH, s.refresh_token, { ...base, maxAge: 60 * 60 * 24 * 7 });
    // The new token must reach this request's server code too.
    request.cookies.set(COOKIE_ACCESS, s.access_token);
  }
  res.cookies.set(COOKIE_SEEN, String(Date.now()), { ...base, maxAge: 60 * 60 * 24 * 7 });
  return res;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image).*)'],
};
