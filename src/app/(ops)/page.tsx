import Link from 'next/link';

import { RevenueChart } from '@/components/ops/charts';
import { PageHeader } from '@/components/ops/frame';
import { KpiCard } from '@/components/ops/kpi';
import { LiveActivity } from '@/components/ops/live-activity';
import { ActionCard, Card, CardTitle, ErrorNote, RangeTabs, StatusDot } from '@/components/ops/ui';
import { requireOps } from '@/lib/ops/auth';
import { opsActivity, opsToday } from '@/lib/ops/data';
import { age, change, clock, greeting, kes, until } from '@/lib/ops/format';
import { healthSummary } from '@/lib/ops/health-summary';

export const dynamic = 'force-dynamic';

const AREA_TONE = (homes: number) => (homes === 0 ? 'text-red' : homes < 5 ? 'text-amber' : 'text-muted');

export default async function CommandCentre({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const ops = await requireOps('/');
  const range = [7, 30, 90].includes(Number((await searchParams).range)) ? Number((await searchParams).range) : 30;
  const [today, activity, health] = await Promise.all([opsToday(range), opsActivity(8), healthSummary().catch(() => null)]);
  const t = today.data;
  const first = ops.name.split(' ')[0];

  if (!t) {
    return (
      <>
        <PageHeader crumb="Today" title="Command centre" />
        <div className="p-7">
          <ErrorNote what="today's numbers" error={today.error ?? 'no data'} />
        </div>
      </>
    );
  }

  const v = t.action.verifications;
  const refund = t.action.refund;
  const needs = (v.waiting > 0 ? 1 : 0) + (refund ? 1 : 0) + (t.action.payouts.count > 0 ? 1 : 0) + (t.action.withdraw.available_kes > 0 ? 1 : 0);
  const moneyOk = t.money_health.length === 0;
  const series = t.revenue_series;
  const funnel = t.funnel;
  const steps = [
    { label: 'Searches', n: funnel.searches },
    { label: 'Listing views', n: funnel.views },
    { label: 'Checkout', n: funnel.checkout },
    { label: 'Paid into escrow', n: funnel.paid },
    { label: 'Moved in / stayed', n: funnel.moved_in },
  ];
  const top = Math.max(1, funnel.searches);
  let drop = { from: '', to: '', rate: 100 };
  for (let i = 1; i < steps.length; i++) {
    const prev = steps[i - 1].n;
    if (prev > 0) {
      const rate = Math.round((steps[i].n / prev) * 100);
      if (rate < drop.rate) drop = { from: steps[i - 1].label.toLowerCase(), to: steps[i].label.toLowerCase(), rate };
    }
  }

  return (
    <>
      <PageHeader crumb="Today" title="Command centre">
        <RangeTabs base="/" value={range} />
      </PageHeader>

      <div className="flex w-full max-w-[1240px] flex-col gap-[18px] px-4 pt-6 pb-10 md:px-7">
        <div>
          <h1 className="m-0 text-[22px] font-semibold tracking-[-0.01em]">
            {greeting()}, {first}
          </h1>
          {moneyOk ? (
            <p className="mt-1 mb-0 text-muted">
              <b className="text-text">
                {needs} {needs === 1 ? 'thing needs' : 'things need'} you.
              </b>{' '}
              Escrow and the ledger match eConfirm as of {clock(new Date().toISOString())}.
            </p>
          ) : (
            <p className="mt-1 mb-0 text-amber">
              <b>
                {needs} {needs === 1 ? 'thing needs' : 'things need'} you.
              </b>{' '}
              The ledger and eConfirm don’t match ({t.money_health.length} {t.money_health.length === 1 ? 'problem' : 'problems'}).{' '}
              <Link href="/finance#reconciliation" className="font-semibold text-amber underline">
                Open reconciliation
              </Link>
            </p>
          )}
        </div>

        <section aria-label="Needs you now" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <ActionCard
            href={v.oldest_id ? `/verifications?id=${v.oldest_id}` : '/verifications'}
            label={v.waiting ? `Verifications · oldest ${age(v.oldest_at).toUpperCase()}` : 'Verifications'}
            tone={v.waiting && age(v.oldest_at).endsWith('d') ? 'red' : v.waiting ? 'amber' : 'muted'}
            urgent={v.waiting > 0 && age(v.oldest_at).endsWith('d')}
            value={`${v.waiting} waiting`}
            cta={v.waiting ? 'Review now' : 'Open the queue'}
          />
          <ActionCard
            href={refund ? `/issues?open=${refund.refund_id}` : '/issues'}
            label={refund ? `Refund window · ${until(refund.ends_at).toUpperCase()} left` : 'Refund window'}
            tone={refund ? 'amber' : 'muted'}
            value={refund ? kes(refund.amount_kes) : 'None open'}
            cta={refund ? refund.label : 'Issues & refunds'}
          />
          <ActionCard
            href="/payouts"
            label="Payouts queued"
            value={`${t.action.payouts.count} · ${kes(t.action.payouts.total_kes)}`}
            cta={t.action.payouts.count ? 'Send via eConfirm' : 'Open payouts'}
          />
          <ActionCard href="/withdraw" label="Available to withdraw" tone="green" value={kes(t.action.withdraw.available_kes)} cta="Withdraw revenue" />
        </section>

        <section aria-label="Key numbers" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard label="GMV" value={t.kpis.gmv.value} money changePct={change(t.kpis.gmv.value, t.kpis.gmv.prev ?? 0)} series={t.kpis.gmv.series} href="/finance" />
          <KpiCard label="Net revenue" value={t.kpis.net.value} money changePct={change(t.kpis.net.value, t.kpis.net.prev ?? 0)} series={t.kpis.net.series} href="/finance" />
          <KpiCard label="Held in escrow" value={t.kpis.escrow.value} money note={`${t.kpis.escrow.bookings ?? 0} bookings`} href="/bookings?status=held" />
          <KpiCard
            label="Move-ins & stays"
            value={t.kpis.moveins.value}
            changePct={change(t.kpis.moveins.value, t.kpis.moveins.prev ?? 0)}
            series={t.kpis.moveins.series}
            bars
            href="/bookings"
          />
        </section>

        <section className="grid grid-cols-1 gap-3 xl:grid-cols-3">
          <Card className="flex flex-col gap-3 p-4 xl:col-span-2">
            <CardTitle>Revenue &amp; GMV · last {range} days</CardTitle>
            <RevenueChart data={series} />
          </Card>
          <Card className="flex flex-col gap-2.5 p-4">
            <CardTitle>Booking funnel · {range} days</CardTitle>
            <div className="num flex flex-col gap-[9px]">
              {steps.map((s, i) => (
                <div key={s.label} className="flex flex-col gap-1">
                  <div className="flex justify-between">
                    <span>{s.label}</span>
                    <span>{s.n.toLocaleString('en-KE')}</span>
                  </div>
                  <div className="h-2 rounded bg-raised">
                    <div className="h-2 rounded" style={{ width: `${Math.max(s.n ? 2 : 0, (s.n / top) * 100)}%`, background: i < 3 ? '#2BB38A' : '#7CE3C0' }} />
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-auto mb-0 text-[12px] text-muted">
              {drop.from ? `Biggest drop: ${drop.from} → ${drop.to} (${drop.rate}%).` : 'No funnel data in this range.'}
              {!funnel.analytics_enabled ? ' Analytics is off in production, so this counts internal test events only.' : ''}
            </p>
          </Card>
        </section>

        <section className="grid grid-cols-1 gap-3 xl:grid-cols-3">
          <Card className="flex flex-col gap-2 p-4">
            <CardTitle>Areas to recruit</CardTitle>
            <p className="mt-0 mb-1 text-[12px] text-muted">Searched a lot, few homes listed.</p>
            <div className="num flex flex-col">
              {t.areas.length === 0 ? <span className="py-2 text-muted">No area searches in this range yet.</span> : null}
              {t.areas.map((a, i) => (
                <div key={a.area} className={`ops-row grid grid-cols-[1fr_100px_70px] gap-2 px-1 py-[7px] ${i < t.areas.length - 1 ? 'border-b border-raised' : ''}`}>
                  <span>{a.area}</span>
                  <span className="text-muted">{a.searches} searches</span>
                  <span className={`text-right ${AREA_TONE(a.homes)}`}>
                    {a.homes} {a.homes === 1 ? 'home' : 'homes'}
                  </span>
                </div>
              ))}
            </div>
          </Card>
          <LiveActivity initial={activity.data ?? []} />
          <Card className="flex flex-col gap-2.5 p-4">
            <CardTitle>System health</CardTitle>
            {health ? (
              <>
                <div className="flex items-center gap-2">
                  <StatusDot tone={health.tone} />
                  <span>
                    {health.passing} of {health.total} checks passing
                  </span>
                </div>
                <div className="flex flex-col gap-2 text-[12px]">
                  {health.lines
                    .filter((l) => !l.ok)
                    .slice(0, 2)
                    .map((l) => (
                      <div key={l.id} className={`flex justify-between rounded-[8px] px-2.5 py-2 ${l.tone === 'red' ? 'bg-red-soft text-red' : 'bg-amber-soft text-amber'}`}>
                        <span>{l.title}</span>
                        <span className="num">{l.value}</span>
                      </div>
                    ))}
                  {health.lines
                    .filter((l) => l.ok)
                    .slice(0, 3)
                    .map((l) => (
                      <div key={l.id} className="flex justify-between px-2.5">
                        <span className="text-muted">{l.title}</span>
                        <span className="num text-green">{l.value ?? '✓'}</span>
                      </div>
                    ))}
                </div>
              </>
            ) : (
              <span className="text-muted">Health checks unavailable.</span>
            )}
            <Link href="/health" className="mt-auto font-medium text-green-light no-underline hover:underline">
              Open system health →
            </Link>
          </Card>
        </section>
      </div>
    </>
  );
}
