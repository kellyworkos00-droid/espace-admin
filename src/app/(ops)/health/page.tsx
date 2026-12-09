import Link from 'next/link';

import { PageHeader } from '@/components/ops/frame';
import { Card, CardTitle, Pill, StatusDot } from '@/components/ops/ui';
import { requireOps } from '@/lib/ops/auth';
import { healthSummary } from '@/lib/ops/health-summary';
import { payoutMode } from '@/lib/ops/payouts';
import { sb } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

/** System health (panel spec §4.10): every check, what is affected, what to do; integrations. */
export default async function HealthPage() {
  await requireOps('/health');
  const [health, config] = await Promise.all([healthSummary(), sb<{ key: string; value: unknown }>('app_config', { query: 'select=key,value&key=in.(analytics_enabled,verification_mode,payments_enabled,map_enabled,id_required_for_withdrawal)' })]);
  const cfg = Object.fromEntries(config.rows.map((r) => [r.key, r.value]));
  const sev = (s?: string) => (s === 'critical' ? 'red' : s === 'high' ? 'amber' : 'grey') as 'red' | 'amber' | 'grey';
  return (
    <>
      <PageHeader crumb="Insights" title="System health" />
      <div className="flex w-full max-w-[1240px] flex-col gap-[18px] px-4 pt-6 pb-10 md:px-7">
        <div className="flex items-center gap-2.5">
          <StatusDot tone={health.tone} />
          <h1 className="m-0 text-[22px] font-semibold">
            {health.passing} of {health.total} checks passing
          </h1>
        </div>
        <section className="grid grid-cols-1 gap-3 xl:grid-cols-3">
          <Card className="flex flex-col gap-2 p-4 xl:col-span-2">
            <CardTitle>Checks</CardTitle>
            {[...health.lines].sort((a, b) => Number(a.ok) - Number(b.ok)).map((l) => (
              <div key={l.id} className={`flex flex-col gap-1 rounded-[8px] px-3 py-2.5 ${l.ok ? '' : l.tone === 'red' ? 'bg-red-soft' : 'bg-amber-soft'}`}>
                <div className="flex justify-between gap-3">
                  <span className={l.ok ? 'text-muted' : l.tone === 'red' ? 'text-red' : 'text-amber'}>{l.title}</span>
                  <span className="num flex items-center gap-2">
                    {l.severity && !l.ok ? <Pill tone={sev(l.severity)}>{l.severity}</Pill> : null}
                    <span className={l.ok ? 'text-green' : ''}>{l.ok ? l.value ?? '✓' : `${l.value ?? ''} affected`}</span>
                  </span>
                </div>
                {!l.ok && l.fix ? <span className="text-[12px] text-muted">What to do: {l.fix}</span> : null}
                {!l.ok && l.href ? (
                  <Link href={l.href} className="text-[12px] text-green-light no-underline hover:underline">
                    Open records →
                  </Link>
                ) : null}
              </div>
            ))}
          </Card>
          <Card className="flex flex-col gap-2.5 p-4">
            <CardTitle>Integrations & switches</CardTitle>
            {[
              ['analytics_enabled', cfg.analytics_enabled === true ? 'On' : 'Off (production rule)', cfg.analytics_enabled !== true],
              ['verification_mode', String(cfg.verification_mode ?? '—'), cfg.verification_mode === 'manual'],
              ['payments_enabled', cfg.payments_enabled === true ? 'On' : 'Off', cfg.payments_enabled === true],
              ['map_enabled', cfg.map_enabled === true ? 'On' : 'Off', true],
              ['id_required_for_withdrawal', cfg.id_required_for_withdrawal === true ? 'On' : 'Off', true],
              ['CEO withdrawals', payoutMode() === 'mock' ? 'Mock (this deployment)' : 'Manual through eConfirm', true],
            ].map(([k, v, ok]) => (
              <div key={String(k)} className="flex justify-between gap-3">
                <span className="text-muted">{String(k)}</span>
                <span className={ok ? 'text-text' : 'text-amber'}>{String(v)}</span>
              </div>
            ))}
            <p className="m-0 text-[12px] text-faint">Switches are changed by migration with Zach’s OK, not from this page.</p>
          </Card>
        </section>
      </div>
    </>
  );
}
