import 'server-only';

import { createHash, timingSafeEqual } from 'crypto';
import { cookies, headers } from 'next/headers';
import QRCode from 'qrcode';
import { redirect } from 'next/navigation';
import { cache } from 'react';

import { sb } from '@/lib/supabase';

import {
  COOKIE_ACCESS,
  COOKIE_REFRESH,
  COOKIE_SEEN,
  STEP_UP_MS,
  canOpen,
  decodeClaims,
  lastTotpAt,
  type OpsRole,
} from './session';
import { totpValid } from './totp';

/**
 * Admin sign-in (panel spec §0.2, redesign §0):
 *   Supabase Auth email + password, then a REQUIRED authenticator code
 *   (Supabase MFA, TOTP) for every admin; roles from public.admin_users
 *   (owner / finance / verifier / support); 12 h idle timeout (middleware);
 *   a fresh code for money actions.
 *
 * Tokens live in httpOnly cookies and are only ever used server-side. The
 * anon key here is the public one; the service role key is used only through
 * lib/supabase.ts for admin_users lookups.
 */

const URL_BASE = process.env.SUPABASE_URL ?? '';
const ANON = process.env.SUPABASE_ANON_KEY ?? '';
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';

export type OpsSession = {
  userId: string;
  email: string;
  name: string;
  role: OpsRole;
  /** Unix ms of the last verified authenticator code (step-up). */
  lastTotpAt: number | null;
  /** Local screenshot mode (never on Vercel). */
  preview: boolean;
  factorId: string | null;
};

type AuthSession = { access_token: string; refresh_token: string; expires_in: number; user?: { id: string; email: string } };

async function authFetch<T>(path: string, init: { method?: string; token?: string; body?: unknown; service?: boolean } = {}): Promise<{ ok: boolean; status: number; data: T }> {
  const key = init.service ? SERVICE : ANON;
  const res = await fetch(`${URL_BASE}/auth/v1${path}`, {
    method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
    headers: {
      apikey: key,
      Authorization: `Bearer ${init.token ?? key}`,
      'Content-Type': 'application/json',
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: 'no-store',
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { message: text };
  }
  return { ok: res.ok, status: res.status, data: data as T };
}

/* ------------------------------------------------------------ local preview (screenshots only) */

/**
 * A signed-in session for local screenshots and proofs, ONLY when all hold:
 * not on Vercel, OPS_LOCAL_PREVIEW=1, and the request comes to localhost.
 * Its role comes from OPS_LOCAL_PREVIEW_ROLE; money stays in mock mode.
 */
async function localPreview(): Promise<OpsSession | null> {
  if (process.env.VERCEL || process.env.OPS_LOCAL_PREVIEW !== '1') return null;
  const host = ((await headers()).get('host') ?? '').split(':')[0];
  if (host !== 'localhost' && host !== '127.0.0.1') return null;
  const role = (process.env.OPS_LOCAL_PREVIEW_ROLE as OpsRole) || 'owner';
  const store = await cookies();
  const stepped = Number(store.get('ops_preview_totp')?.value ?? '');
  return {
    userId: '00000000-0000-0000-0000-000000000000',
    email: 'local-preview@localhost',
    name: process.env.OPS_LOCAL_PREVIEW_NAME || 'Zach Nduane',
    role,
    lastTotpAt: Number.isFinite(stepped) && stepped > 0 ? stepped : null,
    preview: true,
    factorId: null,
  };
}

export function isLocalPreviewEnv() {
  return !process.env.VERCEL && process.env.OPS_LOCAL_PREVIEW === '1';
}

/* ------------------------------------------------------------ cookies */

async function secureRequest() {
  const h = await headers();
  const proto = h.get('x-forwarded-proto');
  if (proto) return proto.split(',')[0].trim() === 'https';
  return (h.get('referer') ?? '').startsWith('https://');
}

export async function setSessionCookies(session: AuthSession) {
  const store = await cookies();
  const secure = await secureRequest();
  const base = { httpOnly: true, sameSite: 'lax' as const, secure, path: '/' };
  store.set(COOKIE_ACCESS, session.access_token, { ...base, maxAge: 60 * 60 * 12 });
  store.set(COOKIE_REFRESH, session.refresh_token, { ...base, maxAge: 60 * 60 * 24 * 7 });
  store.set(COOKIE_SEEN, String(Date.now()), { ...base, maxAge: 60 * 60 * 24 * 7 });
}

export async function clearSession() {
  const store = await cookies();
  const token = store.get(COOKIE_ACCESS)?.value;
  if (token) await authFetch('/logout', { method: 'POST', token }).catch(() => undefined);
  for (const c of [COOKIE_ACCESS, COOKIE_REFRESH, COOKIE_SEEN, 'ops_preview_totp']) store.delete(c);
}

/* ------------------------------------------------------------ the signed-in admin */

type AuthUser = { id: string; email: string; factors?: { id: string; factor_type: string; status: string }[]; user_metadata?: { full_name?: string } };

export const getAuthUser = cache(async (): Promise<{ user: AuthUser; token: string } | null> => {
  const token = (await cookies()).get(COOKIE_ACCESS)?.value;
  if (!token) return null;
  const res = await authFetch<AuthUser>('/user', { token });
  return res.ok ? { user: res.data, token } : null;
});

type AdminRow = { user_id: string; email: string; full_name: string | null; role: OpsRole; disabled_at: string | null };

/**
 * The signed-in admin's own row, read with THEIR token (RLS: a user sees only
 * their own admin_users row), so sign-in works even where the service-role key
 * is missing. Falls back to the service role when no token is given.
 */
async function adminRow(userId: string, token?: string): Promise<AdminRow | null> {
  const query = `select=user_id,email,full_name,role,disabled_at&user_id=eq.${encodeURIComponent(userId)}&disabled_at=is.null`;
  if (token && URL_BASE && ANON) {
    const res = await fetch(`${URL_BASE}/rest/v1/admin_users?${query}`, { headers: { apikey: ANON, Authorization: `Bearer ${token}` }, cache: 'no-store' }).catch(() => null);
    if (res?.ok) {
      const rows = (await res.json()) as AdminRow[];
      return rows[0] ?? null;
    }
  }
  const res = await sb<AdminRow>('admin_users', { query });
  return res.rows[0] ?? null;
}

/** True when this deployment is missing the server-only service-role key. */
export function serviceKeyMissing() {
  return !SERVICE;
}

/** The signed-in admin at aal2, or null. Cached per request. */
/**
 * Is the authenticator (2FA) step switched on? app_config.ops_require_2fa,
 * read with the public key (app_config is readable by anyone), so it works
 * even without the service key. Off unless it is exactly true.
 */
export const twoFactorRequired = cache(async (): Promise<boolean> => {
  if (!URL_BASE || !ANON) return true;
  const res = await fetch(`${URL_BASE}/rest/v1/app_config?select=value&key=eq.ops_require_2fa`, { headers: { apikey: ANON }, cache: 'no-store' }).catch(() => null);
  if (!res?.ok) return true; // can't tell: stay safe
  const rows = (await res.json()) as { value: unknown }[];
  return rows[0]?.value === true;
});

export const getOps = cache(async (): Promise<OpsSession | null> => {
  const preview = await localPreview();
  if (preview) return preview;
  const auth = await getAuthUser();
  if (!auth) return null;
  const claims = decodeClaims(auth.token);
  const need2fa = await twoFactorRequired();
  if (need2fa && claims?.aal !== 'aal2') return null;
  const row = await adminRow(auth.user.id, auth.token);
  if (!row) return null;
  const factor = auth.user.factors?.find((f) => f.factor_type === 'totp' && f.status === 'verified');
  return {
    userId: auth.user.id,
    email: row.email,
    name: row.full_name || auth.user.user_metadata?.full_name || row.email,
    role: row.role,
    // 2FA switched off: money steps count as freshly confirmed.
    lastTotpAt: need2fa ? lastTotpAt(claims) : Date.now(),
    preview: false,
    factorId: factor?.id ?? null,
  };
});

/** Guards a page: signed in, second factor done, role allowed to open it. */
export async function requireOps(path: string, roles?: OpsRole[]): Promise<OpsSession> {
  const ops = await getOps();
  if (!ops) {
    const auth = await getAuthUser();
    redirect(auth && (await twoFactorRequired()) ? '/login/2fa' : `/login?next=${encodeURIComponent(path)}`);
  }
  if ((roles && !roles.includes(ops.role) && ops.role !== 'owner') || !canOpen(ops.role, path)) {
    redirect(`/forbidden?from=${encodeURIComponent(path)}`);
  }
  return ops;
}

/** For server actions: same checks, but returns the session or throws. */
export async function opsFor(roles: OpsRole[] | '*'): Promise<OpsSession> {
  const ops = await getOps();
  if (!ops) throw new Error('Your session ended. Sign in again.');
  if (roles !== '*' && !roles.includes(ops.role) && ops.role !== 'owner') throw new Error('Your role cannot do this.');
  return ops;
}

/** "zach@… (owner)" for the audit log. */
export function actorOf(ops: OpsSession) {
  return `${ops.email} (${ops.role}${ops.preview ? ', local preview' : ''})`;
}

/* ------------------------------------------------------------ sign-in steps */

function safeEqual(a: string, b: string) {
  const d = (v: string) => createHash('sha256').update(v).digest();
  return timingSafeEqual(d(a), d(b));
}

/**
 * One-time handover from the old shared login: while NO active owner exists,
 * the person holding the old console credentials (ADMIN_EMAIL/ADMIN_PASSWORD
 * in the server environment) becomes the owner's Supabase Auth account on
 * their first sign-in, and must enrol an authenticator before anything else.
 */
async function bootstrapOwner(email: string, password: string): Promise<boolean> {
  const envEmail = (process.env.ADMIN_EMAIL ?? '').trim().toLowerCase();
  const envPassword = process.env.ADMIN_PASSWORD ?? '';
  if (!envEmail || !envPassword || envPassword === 'change-me-now') return false;
  if (!(safeEqual(email.trim().toLowerCase(), envEmail) && safeEqual(password, envPassword))) return false;
  const owners = await sb('admin_users', { query: 'select=user_id&role=eq.owner&disabled_at=is.null&limit=1' });
  if (owners.error || owners.rows.length > 0) return false;

  let created = await authFetch<{ id?: string; msg?: string }>('/admin/users', {
    service: true,
    body: { email: envEmail, password, email_confirm: true, user_metadata: { full_name: 'Zach Nduane' } },
  });
  let userId = created.data?.id;
  if (!created.ok) {
    const list = await authFetch<{ users: { id: string; email: string }[] }>(`/admin/users?per_page=200`, { service: true });
    userId = list.data.users?.find((u) => u.email === envEmail)?.id;
  }
  if (!userId) return false;
  const insert = await sb('admin_users', {
    method: 'POST',
    body: { user_id: userId, email: envEmail, full_name: 'Zach Nduane', role: 'owner', created_by: 'first sign-in (handover from the shared login)' },
  });
  if (insert.error) return false;
  await sb('admin_audit_log', { method: 'POST', body: { actor: `${envEmail} (owner)`, action: 'ops_owner_bootstrapped', detail: { user_id: userId } } });
  created = { ok: true, status: 200, data: {} };
  return created.ok;
}

export type SignInResult = { ok: true; next: '2fa' | 'done' } | { ok: false; error: string };

export async function signIn(email: string, password: string): Promise<SignInResult> {
  if (!URL_BASE || !ANON) return { ok: false, error: 'Sign-in is not configured on this deployment (SUPABASE_URL / SUPABASE_ANON_KEY).' };
  let res = await authFetch<AuthSession & { error_description?: string; msg?: string }>('/token?grant_type=password', { body: { email: email.trim(), password } });
  if (!res.ok && (await bootstrapOwner(email, password))) {
    res = await authFetch('/token?grant_type=password', { body: { email: email.trim(), password } });
  }
  if (!res.ok) return { ok: false, error: 'That email and password don’t match an admin account.' };
  const userId = res.data.user?.id ?? decodeClaims(res.data.access_token)?.sub ?? '';
  const row = await adminRow(userId, res.data.access_token);
  if (!row) {
    await authFetch('/logout', { method: 'POST', token: res.data.access_token }).catch(() => undefined);
    return { ok: false, error: 'This account has no access to the console. Ask the owner to add you in Settings → Team.' };
  }
  await setSessionCookies(res.data);
  return { ok: true, next: (await twoFactorRequired()) ? '2fa' : 'done' };
}

const COOKIE_ENROLL = 'ops_enroll';

/**
 * Where second-factor set-up stands. Rendering NEVER creates a key: that
 * happens once, in startEnrolment(), so a reload or a wrong code can't swap
 * the key the person already added to their app.
 *   verify   - a verified authenticator exists: ask for the code
 *   pending  - a key was shown already (cookie): keep using it (hint = last 4)
 *   fresh    - nothing yet: the page calls startEnrolment() to show a key
 */
export async function secondFactorState(): Promise<
  | { kind: 'verify'; factorId: string }
  | { kind: 'pending'; factorId: string; hint: string }
  | { kind: 'fresh' }
  | { kind: 'signed-out' }
> {
  const auth = await getAuthUser();
  if (!auth) return { kind: 'signed-out' };
  const verified = auth.user.factors?.find((f) => f.factor_type === 'totp' && f.status === 'verified');
  if (verified) return { kind: 'verify', factorId: verified.id };
  const [factorId, hint] = ((await cookies()).get(COOKIE_ENROLL)?.value ?? '').split('.');
  if (factorId && auth.user.factors?.some((f) => f.id === factorId && f.status !== 'verified')) return { kind: 'pending', factorId, hint: hint ?? '' };
  return { kind: 'fresh' };
}

/** Creates ONE set-up key (removing any half-finished ones) and remembers it. Server actions only. */
export async function startEnrolment(): Promise<{ factorId: string; qr: string; secret: string } | { error: string }> {
  const auth = await getAuthUser();
  if (!auth) return { error: 'Your session ended. Sign in again.' };
  for (const f of auth.user.factors ?? []) {
    if (f.status !== 'verified') await authFetch(`/factors/${f.id}`, { method: 'DELETE', token: auth.token });
  }
  const res = await authFetch<{ id: string; totp: { qr_code: string; secret: string; uri: string } }>('/factors', {
    token: auth.token,
    body: { factor_type: 'totp', friendly_name: `E-Space Ops ${Date.now()}`, issuer: 'E-Space Ops' },
  });
  if (!res.ok) return { error: 'Could not start authenticator set-up. Try again.' };
  // Supabase's qr_code is raw SVG text; draw our own PNG from the otpauth:// link.
  const qr = await QRCode.toDataURL(res.data.totp.uri, { margin: 1, width: 360, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } });
  (await cookies()).set(COOKIE_ENROLL, `${res.data.id}.${res.data.totp.secret.slice(-4)}`, { httpOnly: true, sameSite: 'lax', secure: await secureRequest(), path: '/', maxAge: 60 * 60 });
  return { factorId: res.data.id, qr, secret: res.data.totp.secret };
}

export async function clearEnrolmentCookie() {
  (await cookies()).delete(COOKIE_ENROLL);
}

/**
 * Supabase returns the QR as raw SVG text after "data:image/svg+xml;utf-8,".
 * Its "#" colours end a URL early, so the image never loaded: encode it.
 */
export function qrDataUrl(raw: string): string {
  const comma = raw.indexOf(',');
  if (!raw.startsWith('data:image/svg+xml') || comma < 0 || raw.slice(0, comma).includes('base64')) return raw;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(raw.slice(comma + 1))}`;
}

/** Challenge + verify a 6-digit code; on success the session becomes aal2. */
export async function verifyCode(factorId: string, code: string): Promise<boolean> {
  if (!/^\d{6}$/.test(code)) return false;
  const auth = await getAuthUser();
  if (!auth) return false;
  const challenge = await authFetch<{ id: string }>(`/factors/${factorId}/challenge`, { token: auth.token, body: {} });
  if (!challenge.ok) return false;
  const verified = await authFetch<AuthSession>(`/factors/${factorId}/verify`, { token: auth.token, body: { challenge_id: challenge.data.id, code } });
  if (!verified.ok) return false;
  await setSessionCookies(verified.data);
  return true;
}

/**
 * Money actions: a FRESH authenticator code. `code` given: verify it now
 * (withdrawals always pass one). No code: accept a code verified in the last
 * 10 minutes (refunds, payouts).
 */
export async function stepUp(ops: OpsSession, code?: string): Promise<{ ok: boolean; error?: string }> {
  if (!ops.preview && !(await twoFactorRequired())) return { ok: true }; // 2FA switched off (app_config.ops_require_2fa)
  if (code !== undefined) {
    if (!/^\d{6}$/.test(code)) return { ok: false, error: 'Enter the 6-digit code from your authenticator app.' };
    if (ops.preview) {
      const secret = process.env.OPS_LOCAL_TOTP_SECRET ?? '';
      if (!secret || !totpValid(secret, code)) return { ok: false, error: 'That code is wrong or expired. Try the new one.' };
      (await cookies()).set('ops_preview_totp', String(Date.now()), { httpOnly: true, sameSite: 'lax', path: '/' });
      return { ok: true };
    }
    if (!ops.factorId) return { ok: false, error: 'No authenticator is set up on this account.' };
    return (await verifyCode(ops.factorId, code)) ? { ok: true } : { ok: false, error: 'That code is wrong or expired. Try the new one.' };
  }
  if (ops.lastTotpAt && Date.now() - ops.lastTotpAt < STEP_UP_MS) return { ok: true };
  return { ok: false, error: 'Confirm with a fresh authenticator code first.' };
}

/**
 * Owner adds an admin: Supabase sends an invite email (they set a password),
 * then they must enrol an authenticator on first sign-in. Role from admin_users.
 */
export async function inviteAdmin(email: string, fullName: string, role: OpsRole, actor: string): Promise<{ ok: boolean; error?: string }> {
  const clean = email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)) return { ok: false, error: 'Enter a valid email.' };
  let res = await authFetch<{ id?: string; msg?: string }>('/invite', { service: true, body: { email: clean, data: { full_name: fullName } } });
  let userId = res.data?.id;
  if (!res.ok) {
    const list = await authFetch<{ users: { id: string; email: string }[] }>('/admin/users?per_page=200', { service: true });
    userId = list.data.users?.find((u) => u.email === clean)?.id;
  }
  if (!userId) return { ok: false, error: 'Supabase could not create the invite.' };
  const up = await sb('admin_users', {
    query: 'on_conflict=user_id',
    method: 'POST',
    body: { user_id: userId, email: clean, full_name: fullName || null, role, created_by: actor, disabled_at: null },
  });
  if (up.error && !/duplicate/i.test(up.error)) return { ok: false, error: up.error };
  if (up.error) await sb('admin_users', { query: `user_id=eq.${userId}`, method: 'PATCH', body: { role, disabled_at: null, full_name: fullName || null } });
  res = { ok: true, status: 200, data: {} };
  return { ok: res.ok };
}
