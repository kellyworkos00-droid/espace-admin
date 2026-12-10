import Link from 'next/link';

import { PageHeader } from '@/components/ops/frame';
import { KpiCard } from '@/components/ops/kpi';
import { Card, CardTitle, RangeTabs, btn } from '@/components/ops/ui';
import { requireOps } from '@/lib/ops/auth';
import { opsToday } from '@/lib/ops/data';
import { sb } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

function perDay(rows: { created_at: string }[], days: number) {
  const out = new Array(days).fill(0);
  const start = Date.now() - days * 86400000;
  for (const r of rows) {
    const i = Math.floor((new Date(r.created_at).getTime() - start) / 86400000);
    if (i >= 0 && i < days) out[i]++;
  }
  return out;
}

/** Growth (panel spec §4.9): demand by area, new users and Spacers, new listings. */
export default async function GrowthPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  await requireOps('/growth');
  const range = [7, 30, 90].includes(Number((await searchParams).range)) ? Number((await searchParams).range) : 30;
  const since = new Date(Date.now() - range * 86400000).toISOString();
  const [today, users, spacers, listings] = await Promise.all([
    opsToday(range),
    sb<{ created_at: string }>('profiles', { query: `select=created_at&created_at=gte.${since}&is_internal=is.false&limit=5000` }),
    sb<{ created_at: string }>('profiles', { query: `select=created_at&created_at=gte.${since}&spacer_kind=not.is.null&limit=5000` }),
    sb<{ created_at: string }>('listings', { query: `select=created_at&created_at=gte.${since}&is_test=is.false&limit=5000` }),
  ]);
  const t = today.data;
  return (
    <>
      <PageHeader crumb="Insights" title="Growth">
        <RangeTabs base="/growth" value={range} />
        <Link href="/marketing" className={btn.secondary + ' py-[7px]'}>
          SMS campaigns
        </Link>
        <Link href="/acquisition" className={btn.secondary + ' py-[7px]'}>
          Acquisition
        </Link>
      </PageHeader>
      <div className="flex w-full max-w-[1240px] flex-col gap-[18px] px-4 pt-6 pb-10 md:px-7">
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <KpiCard label="New users" value={users.rows.length} series={perDay(users.rows, range)} />
          <KpiCard label="New Spacers" value={spacers.rows.length} series={perDay(spacers.rows, range)} bars />
          <KpiCard label="New listings" value={listings.rows.length} series={perDay(listings.rows, range)} bars />
        </section>
        <section className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          <Card className="flex flex-col gap-2 p-4">
            <CardTitle>Search demand by area</CardTitle>
            <p className="m-0 text-[12px] text-muted">Searches vs live homes. {t && !t.funnel.analytics_enabled ? 'Analytics is off in production, so this shows internal test searches only.' : ''}</p>
            <div className="num flex flex-col">
              {(t?.areas ?? []).length === 0 ? <span className="py-2 text-muted">No area searches in this range.</span> : null}
              {(t?.areas ?? []).map((a) => (
                <div key={a.area} className="ops-row grid grid-cols-[1fr_110px_80px] gap-2 border-b border-raised px-1 py-[7px]">
                  <span>{a.area}</span>
                  <span className="text-muted">{a.searches} searches</span>
                  <span className={`text-right ${a.homes === 0 ? 'text-red' : a.homes < 5 ? 'text-amber' : 'text-muted'}`}>{a.homes} homes</span>
                </div>
              ))}
            </div>
          </Card>
          <Card className="flex flex-col gap-2 p-4">
            <CardTitle>Funnel · {range} days</CardTitle>
            <div className="num flex flex-col gap-2">
              {t
                ? (
                    [
                      ['Searches', t.funnel.searches],
                      ['Listing views', t.funnel.views],
                      ['Checkout', t.funnel.checkout],
                      ['Paid into escrow', t.funnel.paid],
                      ['Moved in / stayed', t.funnel.moved_in],
                    ] as [string, number][]
                  ).map(([l, n]) => (
                    <div key={l} className="flex justify-between">
                      <span className="text-muted">{l}</span>
                      <span>{n.toLocaleString('en-KE')}</span>
                    </div>
                  ))
                : null}
            </div>
            <p className="m-0 text-[12px] text-faint">Time-to-fill by area, the Spacer leaderboard and cohort retention come once real bookings exist.</p>
          </Card>
        </section>
      </div>
    </>
  );
}
