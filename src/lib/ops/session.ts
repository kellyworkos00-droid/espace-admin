/**
 * Session cookies and token helpers shared by middleware (edge) and server code.
 * No secrets here: tokens are Supabase Auth JWTs, validated by Supabase on use.
 */

export const COOKIE_ACCESS = 'ops_at';
export const COOKIE_REFRESH = 'ops_rt';
export const COOKIE_SEEN = 'ops_seen';

/** Sessions end after 12 hours without activity. */
export const IDLE_LIMIT_MS = 12 * 60 * 60 * 1000;
/** Money actions (refunds, payouts) need an authenticator code verified this recently. */
export const STEP_UP_MS = 10 * 60 * 1000;

export type Claims = {
  sub?: string;
  email?: string;
  exp?: number;
  aal?: 'aal1' | 'aal2';
  amr?: { method: string; timestamp: number }[];
  session_id?: string;
};

/** Reads a JWT payload without verifying it (Supabase verifies on every API call). */
export function decodeClaims(token: string | undefined | null): Claims | null {
  if (!token) return null;
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '='));
    return JSON.parse(json) as Claims;
  } catch {
    return null;
  }
}

/** When the user last proved an authenticator code (ms), from the token's amr claim. */
export function lastTotpAt(claims: Claims | null): number | null {
  const t = claims?.amr?.filter((a) => a.method === 'totp').map((a) => a.timestamp * 1000);
  return t && t.length ? Math.max(...t) : null;
}

export function idleExpired(seen: string | undefined, now = Date.now()): boolean {
  const at = Number(seen);
  return !Number.isFinite(at) || now - at > IDLE_LIMIT_MS;
}

/** Roles and what each may open. Owner may do everything. */
export type OpsRole = 'owner' | 'finance' | 'verifier' | 'support';

export const ROLE_PAGES: Record<OpsRole, string[] | '*'> = {
  owner: '*',
  finance: ['/', '/finance', '/payouts', '/issues', '/bookings', '/people', '/audit', '/health', '/growth'],
  verifier: ['/', '/verifications', '/listings-review', '/listings', '/people', '/reviews', '/health'],
  support: ['/', '/support', '/people', '/bookings', '/listings', '/reviews', '/issues', '/listings-review', '/notifications'],
};

export function canOpen(role: OpsRole, path: string): boolean {
  const pages = ROLE_PAGES[role];
  if (pages === '*') return true;
  const top = '/' + (path.split('/')[1] ?? '');
  return pages.includes(top === '/' ? '/' : top);
}
