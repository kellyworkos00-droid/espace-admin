import { Shell } from '@/components/shell';
import { Metric, PageHead, LoadError } from '@/components/ui';
import { requireAdmin } from '@/lib/auth';
import { hasServiceRole, sb } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

/**
 * The listing journey funnel: where Spacers stop.
 *
 * From listing_flow_events, written by the app: a step viewed, a step
 * completed (with the seconds spent on it), a draft abandoned (Save & exit),
 * a listing published. Per step and per type: how many saw it, how many
 * finished it, the median time, and the share lost there.
 */

type Event = { event: string; draft_id: string | null; step: string | null; listing_type: string | null; seconds: number | null; created_at: string };

const ORDER = ['type', 'role', 'kind', 'location', 'getting_there', 'basics', 'amenities', 'photos', 'title', 'description', 'rules', 'utilities', 'safety', 'availability', 'price', 'cancellation'];
const TYPES = [
  { key: 'all', label: 'All types' },
  { key: 'short_stay', label: 'BnB' },
  { key: 'rental', label: 'Rental' },
  { key: 'commercial', label: 'Commercial' },
];

function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export default async function ListingFunnelPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  await requireAdmin();
  const { type = 'all' } = await searchParams;
  const since = new Date(Date.now() - 90 * 86_400_000).toISOString();
  const result = await sb<Event>('listing_flow_events', {
    query: `select=event,draft_id,step,listing_type,seconds,created_at&created_at=gte.${since}&order=created_at.asc&limit=20000`,
  });
  const events = result.rows.filter((row) => type === 'all' || row.listing_type === type);

  const drafts = new Set(events.map((row) => row.draft_id).filter(Boolean));
  const published = new Set(events.filter((row) => row.event === 'listing_published').map((row) => row.draft_id));
  const rows = ORDER.map((step) => {
    const viewed = new Set(events.filter((row) => row.event === 'listing_step_viewed' && row.step === step).map((row) => row.draft_id));
    const completed = events.filter((row) => row.event === 'listing_step_completed' && row.step === step);
    const done = new Set(completed.map((row) => row.draft_id));
    const abandoned = new Set(events.filter((row) => row.event === 'listing_draft_abandoned' && row.step === step).map((row) => row.draft_id));
    return {
      step,
      viewed: viewed.size,
      completed: done.size,
      abandoned: abandoned.size,
      medianSeconds: median(completed.map((row) => row.seconds ?? 0).filter((value) => value > 0)),
      dropOff: viewed.size ? Math.round(((viewed.size - done.size) / viewed.size) * 100) : null,
    };
  }).filter((row) => row.viewed > 0);
  const worst = [...rows].filter((row) => row.dropOff != null).sort((a, b) => (b.dropOff ?? 0) - (a.dropOff ?? 0))[0];

  return (
    <Shell>
      <PageHead title="Listing funnel" description="Where Spacers stop in the listing journey. Last 90 days." />
      <LoadError error={result.error} what="listing flow events" keyed={hasServiceRole} />

      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        {TYPES.map((item) => (
          <a key={item.key} href={`/listing-funnel?type=${item.key}`} className={`btn small ${item.key === type ? 'primary' : 'ghost'}`}>
            {item.label}
          </a>
        ))}
      </div>

      <div className="grid cols-3" style={{ marginBottom: 16 }}>
        <Metric label="Drafts started" value={drafts.size} />
        <Metric label="Published" value={published.size} hint={drafts.size ? `${Math.round((published.size / drafts.size) * 100)}% of drafts` : undefined} />
        <Metric label="Biggest drop-off" value={worst ? worst.step : '—'} hint={worst?.dropOff != null ? `${worst.dropOff}% stop here` : undefined} tone={worst && (worst.dropOff ?? 0) > 30 ? 'bad' : undefined} />
      </div>

      <table className="table">
        <thead>
          <tr>
            <th>Step</th>
            <th className="num">Saw it</th>
            <th className="num">Finished</th>
            <th className="num">Left here</th>
            <th className="num">Median time</th>
            <th className="num">Drop-off</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.step}>
              <td>{row.step.replace(/_/g, ' ')}</td>
              <td className="num">{row.viewed}</td>
              <td className="num">{row.completed}</td>
              <td className="num">{row.abandoned}</td>
              <td className="num">{row.medianSeconds != null ? `${row.medianSeconds}s` : '—'}</td>
              <td className="num">{row.dropOff != null ? `${row.dropOff}%` : '—'}</td>
            </tr>
          ))}
          {rows.length === 0 ? (
            <tr>
              <td colSpan={6} className="dim">
                No journey events yet. They start when Spacers use the new listing journey (build 47 and later).
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </Shell>
  );
}
