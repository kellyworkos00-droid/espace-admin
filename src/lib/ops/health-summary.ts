import 'server-only';

import { unstable_cache } from 'next/cache';

import { runHealthChecks, type HealthCheck } from '@/lib/health';
import { getOverview } from '@/lib/queries';
import { rpc, sb } from '@/lib/supabase';
import type { StuckRow } from '@/lib/ops/verification-status';

export type HealthLine = { id: string; title: string; ok: boolean; tone: 'green' | 'amber' | 'red'; value?: string; href?: string; fix?: string; severity?: string; affected?: number };
export type HealthSummary = { total: number; passing: number; tone: 'green' | 'amber' | 'red'; lines: HealthLine[]; failing: HealthCheck[] };

/**
 * One health picture for the sidebar dot, the Command centre card and the
 * System health page: the data checks (lib/health.ts) plus money and
 * integration checks. Cached for 60 s.
 */
export const healthSummary = unstable_cache(
  async (): Promise<HealthSummary> => {
    const [overview, money, unbalanced, lastWebhook, push, pushV2, stuck] = await Promise.all([
      getOverview(),
      rpc<{ problem: string; ref: string; detail: string }[]>('money_health', {}),
      sb<{ transaction_id: string }>('ledger_entries', { query: 'select=transaction_id&limit=1' }),
      sb<{ received_at: string }>('payment_events', { query: 'select=received_at&order=received_at.desc&limit=1' }),
      sb<{ status: string }>('push_outbox', { query: 'select=status&created_at=gte.' + new Date(Date.now() - 7 * 86400000).toISOString() + '&limit=1000' }),
      rpc<{ dispatcher_on: boolean; delivery_rate_24h: number | null; deliveries_24h: number; devices_no_success_7d: number; dispatcher_last_run: string | null }>('push_v2_health', {}),
      rpc<StuckRow[]>('idv_stuck', {}),
    ]);
    // Push v2 (spec: delivery rate 24 h >= 95%, devices with no delivery in 7 days, dispatcher last run).
    const v2 = pushV2.data;
    const runAgeMin = v2?.dispatcher_last_run ? Math.round((Date.now() - new Date(v2.dispatcher_last_run).getTime()) / 60000) : null;
    const report = runHealthChecks({
      listings: overview.listings.rows,
      bookings: overview.bookings.rows,
      payments: overview.payments.rows,
      payouts: overview.payouts.rows,
      profiles: overview.profiles.rows,
      stuck: stuck.data ?? [],
    });
    void unbalanced;
    const moneyProblems = money.data ?? [];
    const pushRows = push.rows;
    const delivered = pushRows.filter((r) => ['sent', 'delivered'].includes(r.status)).length;
    const pushRate = pushRows.length ? Math.round((delivered / pushRows.length) * 100) : null;
    const webhookAgeMin = lastWebhook.rows[0] ? Math.round((Date.now() - new Date(lastWebhook.rows[0].received_at).getTime()) / 60000) : null;

    const lines: HealthLine[] = [
      ...report.checks.map((c) => {
        const failing = report.failing.some((f) => f.id === c.id);
        return {
          id: c.id,
          title: c.title,
          ok: !failing,
          tone: (!failing ? 'green' : c.severity === 'critical' ? 'red' : 'amber') as HealthLine['tone'],
          value: failing ? `${c.items.length}` : undefined,
          href: c.href,
          fix: c.fix,
          severity: c.severity,
          affected: c.items.length,
        };
      }),
      {
        id: 'money_health',
        title: 'Money matches the ledger',
        ok: moneyProblems.length === 0,
        tone: moneyProblems.length === 0 ? 'green' : 'red',
        value: moneyProblems.length ? `${moneyProblems.length}` : undefined,
        href: '/finance',
        fix: moneyProblems.map((p) => p.problem).join(', '),
      },
      {
        id: 'push',
        title: 'Push delivery (7 days)',
        ok: pushRate === null || pushRate >= 90,
        tone: pushRate === null || pushRate >= 90 ? 'green' : 'amber',
        value: pushRate === null ? 'no sends' : `${pushRate}%`,
      },
      {
        id: 'push_v2_rate',
        title: 'Push delivery rate, 24 h',
        ok: !v2?.dispatcher_on || v2.delivery_rate_24h === null || v2.delivery_rate_24h >= 95,
        tone: !v2?.dispatcher_on || v2.delivery_rate_24h === null || v2.delivery_rate_24h >= 95 ? 'green' : v2.delivery_rate_24h < 80 ? 'red' : 'amber',
        value: !v2 ? 'unknown' : !v2.dispatcher_on ? 'push v2 off' : v2.delivery_rate_24h === null ? 'no sends' : `${v2.delivery_rate_24h}% of ${v2.deliveries_24h}`,
        href: '/notifications',
        fix: 'Open Insights > Notifications for the error codes.',
      },
      {
        id: 'push_v2_silent_devices',
        title: 'Devices with no successful delivery in 7 days',
        ok: !v2?.dispatcher_on || (v2.devices_no_success_7d ?? 0) === 0,
        tone: !v2?.dispatcher_on || (v2.devices_no_success_7d ?? 0) === 0 ? 'green' : 'amber',
        value: v2?.dispatcher_on && v2.devices_no_success_7d ? `${v2.devices_no_success_7d}` : '0',
        href: '/notifications',
        fix: 'Look the person up in Notifications; usually a battery saver or notifications turned off.',
      },
      {
        id: 'push_v2_dispatcher',
        title: 'Dispatcher last run',
        ok: !v2?.dispatcher_on || (runAgeMin !== null && runAgeMin <= 10),
        tone: !v2?.dispatcher_on || (runAgeMin !== null && runAgeMin <= 10) ? 'green' : 'red',
        value: !v2?.dispatcher_on ? 'push v2 off' : runAgeMin === null ? 'never' : `${runAgeMin} min ago`,
        href: '/notifications',
        fix: 'The push-dispatcher function is not running: check it is deployed and FCM_SERVICE_ACCOUNT is set.',
      },
      {
        id: 'webhook',
        title: 'Last eConfirm webhook',
        ok: true,
        tone: 'green',
        value: webhookAgeMin === null ? 'none yet' : webhookAgeMin < 120 ? `${webhookAgeMin} min ago` : `${Math.round(webhookAgeMin / 60)} h ago`,
      },
    ];
    const passing = lines.filter((l) => l.ok).length;
    const tone = lines.some((l) => l.tone === 'red') ? 'red' : lines.some((l) => l.tone === 'amber') ? 'amber' : 'green';
    return { total: lines.length, passing, tone, lines, failing: report.failing };
  },
  ['ops-health-summary'],
  { revalidate: 60, tags: ['ops-health'] },
);
