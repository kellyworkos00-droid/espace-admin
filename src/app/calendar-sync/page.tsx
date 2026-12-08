import { revalidatePath } from 'next/cache';

import { Shell } from '@/components/shell';
import { Badge, Empty, LoadError, Metric, Notice, PageHead, SectionTitle, Table, ago, when } from '@/components/ui';
import { adminActor, requireAdmin } from '@/lib/auth';
import { hasServiceRole, sb } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

/**
 * Calendar sync monitoring: every imported calendar's health, the clashes it
 * found, and how the engine is doing. Feeds sync every 15 minutes (pg_cron,
 * every minute, picks the due ones); a failure keeps a feed's blocks as they
 * were and backs off 15m -> 30m -> 1h -> 2h.
 */

type Feed = {
  id: string;
  listing_id: string;
  platform: string;
  display_name: string;
  import_host: string | null;
  status: string;
  last_success_at: string | null;
  last_attempt_at: string | null;
  next_sync_at: string | null;
  consecutive_failures: number;
  last_error_code: string | null;
  last_error_message: string | null;
  nights_blocked_next_90d: number;
  needs_confirmation: boolean;
  created_at: string;
};
type Conflict = { id: string; listing_id: string; platform: string | null; booking_id: string | null; nights: string; status: string; detected_at: string; resolved_at: string | null; resolved_by: string | null; note: string | null };
type Run = { started_at: string; outcome: string; fetch_ms: number | null; trigger: string; error_code: string | null };
type Listing = { id: string; title: string };

const TONE: Record<string, 'green' | 'amber' | 'red' | 'grey' | 'blue'> = { active: 'green', warning: 'amber', error: 'red', paused: 'grey', connecting: 'blue' };

function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export default async function CalendarSyncPage({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  await requireAdmin();
  const { filter = 'all' } = await searchParams;
  const week = new Date(Date.now() - 7 * 86_400_000).toISOString();

  const [feeds, conflicts, runs, listings] = await Promise.all([
    sb<Feed>('calendar_feeds', {
      query: 'select=id,listing_id,platform,display_name,import_host,status,last_success_at,last_attempt_at,next_sync_at,consecutive_failures,last_error_code,last_error_message,nights_blocked_next_90d,needs_confirmation,created_at&order=status.asc,last_success_at.asc.nullsfirst&limit=1000',
    }),
    sb<Conflict>('calendar_conflicts', { query: 'select=*&order=detected_at.desc&limit=200' }),
    sb<Run>('calendar_sync_runs', { query: `select=started_at,outcome,fetch_ms,trigger,error_code&started_at=gte.${week}&order=started_at.desc&limit=20000` }),
    sb<Listing>('listings', { query: 'select=id,title&limit=5000' }),
  ]);
  const titleOf = new Map(listings.rows.map((l) => [l.id, l.title]));

  async function resolve(formData: FormData) {
    'use server';
    await requireAdmin();
    const id = String(formData.get('id') ?? '');
    if (!id) return;
    await sb('calendar_conflicts', {
      query: `id=eq.${id}`,
      method: 'PATCH',
      body: { status: 'resolved', resolved_at: new Date().toISOString(), resolved_by: `admin:${await adminActor()}`, note: String(formData.get('note') ?? '') || null },
    });
    revalidatePath('/calendar-sync');
  }

  const hour = Date.now() - 3600_000;
  const day = Date.now() - 86_400_000;
  const lastHour = runs.rows.filter((r) => Date.parse(r.started_at) >= hour);
  const lastDay = runs.rows.filter((r) => Date.parse(r.started_at) >= day);
  const okRate = lastDay.length ? Math.round((lastDay.filter((r) => r.outcome !== 'failed').length / lastDay.length) * 1000) / 10 : null;
  const fetchMedian = median(lastDay.map((r) => r.fetch_ms).filter((v): v is number => typeof v === 'number'));
  const conflictsWeek = conflicts.rows.filter((c) => c.detected_at >= week).length;
  const open = conflicts.rows.filter((c) => c.status === 'open');
  const shown = filter === 'errors' ? feeds.rows.filter((f) => f.status === 'error' || f.status === 'warning' || f.needs_confirmation) : feeds.rows;
  const stale = feeds.rows.filter((f) => f.status !== 'paused' && Date.now() - Date.parse(f.last_success_at ?? f.created_at) > 7 * 86_400_000);
  const codes = new Map<string, number>();
  for (const r of lastDay) if (r.error_code) codes.set(r.error_code, (codes.get(r.error_code) ?? 0) + 1);

  return (
    <Shell badges={{ '/calendar-sync': open.length }}>
      <PageHead title="Calendar sync" description="Airbnb, Booking.com, Vrbo and iCal feeds: health, clashes and engine metrics." />
      <LoadError error={feeds.error ?? runs.error} what="calendar sync" keyed={hasServiceRole} />

      <div className="grid cols-4" style={{ marginBottom: 16 }}>
        <Metric label="Syncs, last hour" value={lastHour.length} hint={`${lastDay.length} in 24 h (${Math.round(lastDay.length / 24)}/h)`} />
        <Metric label="Success rate, 24 h" value={okRate == null ? '—' : `${okRate}%`} tone={okRate != null && okRate < 90 ? 'warn' : undefined} hint={[...codes.entries()].map(([k, v]) => `${k} ${v}`).join(' · ') || 'No failures'} />
        <Metric label="Median fetch" value={fetchMedian == null ? '—' : `${fetchMedian} ms`} hint="24 h, real HTTP fetches" />
        <Metric label="Clashes this week" value={conflictsWeek} tone={open.length ? 'bad' : undefined} hint={`${open.length} open`} />
      </div>

      {stale.length ? (
        <Notice tone="warn" title={`${stale.length} calendar${stale.length === 1 ? '' : 's'} not synced for 7+ days`}>
          Their blocks are kept; those listings take requests instead of instant bookings until a sync succeeds.
        </Notice>
      ) : null}

      <SectionTitle count={open.length}>Clashes</SectionTitle>
      <Table head={['Listing', 'From', 'Nights', 'Found', 'Status', '']}>
        {conflicts.rows.length ? (
          conflicts.rows.map((c) => {
            const [from, to] = c.nights.replace(/[[\])]/g, '').split(',');
            return (
              <tr key={c.id}>
                <td>
                  <div style={{ fontWeight: 700 }}>{titleOf.get(c.listing_id) ?? c.listing_id}</div>
                  <div className="mono">booking {c.booking_id?.slice(0, 8) ?? '—'}</div>
                </td>
                <td>{c.platform ?? '—'}</td>
                <td className="nowrap">
                  {from} → {to}
                </td>
                <td className="dim nowrap">{ago(c.detected_at)}</td>
                <td>
                  <Badge value={c.status} tone={c.status === 'open' ? 'red' : 'grey'} />
                  {c.resolved_by ? <div className="dim">{c.resolved_by}</div> : null}
                </td>
                <td>
                  {c.status === 'open' ? (
                    <form action={resolve} style={{ display: 'flex', gap: 6 }}>
                      <input type="hidden" name="id" value={c.id} />
                      <input name="note" placeholder="How it was sorted" />
                      <button className="btn small" type="submit">
                        Mark resolved
                      </button>
                    </form>
                  ) : (
                    <span className="dim">{c.note}</span>
                  )}
                </td>
              </tr>
            );
          })
        ) : (
          <Empty>No clashes found. Each one appears here the moment a sync finds it.</Empty>
        )}
      </Table>

      <SectionTitle count={shown.length}>Feeds</SectionTitle>
      <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
        <a className={`btn small${filter === 'all' ? ' primary' : ''}`} href="/calendar-sync">
          All
        </a>
        <a className={`btn small${filter === 'errors' ? ' primary' : ''}`} href="/calendar-sync?filter=errors">
          Errors and warnings
        </a>
      </div>
      <Table head={['Listing', 'Calendar', 'Status', 'Last success', 'Failures', 'Last error', 'Next sync', 'Nights (90d)']}>
        {shown.length ? (
          shown.map((f) => (
            <tr key={f.id}>
              <td style={{ fontWeight: 700 }}>{titleOf.get(f.listing_id) ?? f.listing_id}</td>
              <td>
                {f.display_name}
                <div className="mono">{f.import_host ?? ''}</div>
              </td>
              <td>
                <Badge value={f.needs_confirmation ? 'confirm removal' : f.status} tone={f.needs_confirmation ? 'amber' : TONE[f.status] ?? 'grey'} />
              </td>
              <td className="dim nowrap">
                <div>{f.last_success_at ? ago(f.last_success_at) : 'never'}</div>
                <div className="mono">{f.last_success_at ? when(f.last_success_at) : ''}</div>
              </td>
              <td className="num">{f.consecutive_failures}</td>
              <td style={{ maxWidth: 260, whiteSpace: 'normal' }}>
                {f.last_error_code ? <span className="mono">{f.last_error_code}</span> : '—'}
                {f.last_error_message ? <div className="dim">{f.last_error_message}</div> : null}
              </td>
              <td className="dim nowrap">{f.next_sync_at ? when(f.next_sync_at) : '—'}</td>
              <td className="num">{f.nights_blocked_next_90d}</td>
            </tr>
          ))
        ) : (
          <Empty>{filter === 'errors' ? 'No feed is failing.' : 'No calendars connected yet.'}</Empty>
        )}
      </Table>
    </Shell>
  );
}
