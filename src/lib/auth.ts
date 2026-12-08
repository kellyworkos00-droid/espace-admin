import 'server-only';

import { redirect } from 'next/navigation';

import { actorOf, getOps, stepUp, type OpsSession } from '@/lib/ops/auth';

/**
 * Legacy entry points, now backed by the ops sign-in (Supabase Auth + a
 * required authenticator code + admin_users roles). The old shared
 * environment login is gone; its credentials only work once, as the owner's
 * first-sign-in handover (lib/ops/auth.ts).
 */

/** Guards a legacy page: any active admin. */
export async function requireAdmin(): Promise<OpsSession> {
  const ops = await getOps();
  if (!ops) redirect('/login');
  return ops;
}

/** Who is acting, for the audit log: "email (role)". */
export async function adminActor(): Promise<string> {
  const ops = await getOps();
  return ops ? actorOf(ops) : 'unknown';
}

/** Re-authentication for money-rule changes: a fresh authenticator code. */
export async function codeMatches(code: string): Promise<boolean> {
  const ops = await getOps();
  if (!ops) return false;
  return (await stepUp(ops, code.trim())).ok;
}
