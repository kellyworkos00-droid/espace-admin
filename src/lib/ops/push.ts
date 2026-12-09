import 'server-only';

import * as webpush from 'web-push';

import { sb } from '@/lib/supabase';

import { healthSummary } from './health-summary';

/**
 * Web push to ops admins (PWA). Needs OPS_VAPID_PUBLIC_KEY and
 * OPS_VAPID_PRIVATE_KEY in the server environment (npx web-push
 * generate-vapid-keys); without them push is off and says so.
 */
export function vapidPublicKey() {
  return process.env.OPS_VAPID_PUBLIC_KEY ?? '';
}

function configured() {
  const pub = process.env.OPS_VAPID_PUBLIC_KEY;
  const priv = process.env.OPS_VAPID_PRIVATE_KEY;
  if (!pub || !priv) return false;
  webpush.setVapidDetails('mailto:espacesupport@gmail.com', pub, priv);
  return true;
}

type Sub = { id: string; user_id: string; endpoint: string; p256dh: string; auth: string; admin_users: { role: string; disabled_at: string | null } | null };

/** Sends to every active admin whose role cares about this kind of alert. */
export async function pushToAdmins(roles: string[], payload: { title: string; body: string; url: string; tag: string }) {
  if (!configured()) return { sent: 0, skipped: 'VAPID keys not set' };
  const subs = await sb<Sub>('ops_push_subscriptions', { query: 'select=id,user_id,endpoint,p256dh,auth,admin_users(role,disabled_at)' });
  let sent = 0;
  for (const s of subs.rows) {
    if (!s.admin_users || s.admin_users.disabled_at) continue;
    if (s.admin_users.role !== 'owner' && !roles.includes(s.admin_users.role)) continue;
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload));
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await sb('ops_push_subscriptions', { query: `id=eq.${s.id}`, method: 'DELETE' });
    }
  }
  return { sent };
}

/**
 * Runs from Vercel Cron: anything new since the last run -> one push each:
 * new ID submissions, failed payouts, critical health checks.
 */
export async function checkAndPush() {
  const state = await sb<{ key: string; checked_at: string }>('ops_push_state', { query: 'select=key,checked_at&key=eq.last' });
  const since = state.rows[0]?.checked_at ?? new Date(Date.now() - 15 * 60_000).toISOString();
  const now = new Date().toISOString();
  const [verifs, failed, health] = await Promise.all([
    sb<{ id: string; full_name: string | null }>('id_verifications', { query: `select=id,full_name&status=eq.submitted&submitted_at=gt.${since}` }),
    sb<{ id: string; amount_kes: number }>('withdrawals', { query: `select=id,amount_kes&status=eq.failed&finished_at=gt.${since}` }),
    healthSummary(),
  ]);
  const out: string[] = [];
  for (const v of verifs.rows) {
    await pushToAdmins(['verifier'], { title: 'New ID to verify', body: `${v.full_name ?? 'Someone'} submitted their ID.`, url: `/verifications?id=${v.id}`, tag: `idv-${v.id}` });
    out.push(`verification ${v.id}`);
  }
  for (const w of failed.rows) {
    await pushToAdmins(['finance'], { title: 'A payout failed', body: `KES ${w.amount_kes.toLocaleString('en-KE')} didn’t go through.`, url: '/payouts?tab=failed', tag: `payout-${w.id}` });
    out.push(`payout ${w.id}`);
  }
  const critical = health.lines.filter((l) => !l.ok && l.tone === 'red');
  if (critical.length) {
    await pushToAdmins([], { title: 'Critical health alert', body: critical.map((c) => c.title).join(', '), url: '/health', tag: `health-${critical.map((c) => c.id).join('-')}` });
    out.push(`health ${critical.length}`);
  }
  await sb('ops_push_state', { query: 'on_conflict=key', method: 'POST', body: { key: 'last', checked_at: now } });
  return out;
}
