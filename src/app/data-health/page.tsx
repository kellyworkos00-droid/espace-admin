import { revalidatePath } from 'next/cache';

import { Shell } from '@/components/shell';
import { Badge, LoadError, PageHead } from '@/components/ui';
import { requireAdmin } from '@/lib/auth';
import { hasServiceRole, sb } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

type Alert = { id: number; raised_at: string; check_key: string; message: string; detail: Record<string, unknown>; resolved_at: string | null };
type Check = { check_key: string; ok: boolean; detail: Record<string, unknown>; for_day: string; run_at: string };

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi', dateStyle: 'medium', timeStyle: 'short' }) : '—');

/**
 * The daily data checks (03:00 EAT, analytics.run_data_checks): event volume
 * against the week, rejected events, snapshot rows, and app payments matched
 * to the server's record. A failing check raises an alert here.
 */
export default async function DataHealthPage() {
  await requireAdmin();
  const [alerts, checks] = await Promise.all([
    sb<Alert>('data_alerts', { query: 'resolved_at=is.null&order=raised_at.desc&limit=50' }),
    sb<Check>('analytics_check_latest', { query: 'order=check_key' }),
  ]);

  async function resolve(formData: FormData) {
    'use server';
    const id = String(formData.get('id') ?? '');
    if (!id) return;
    await sb('data_alerts', { query: `id=eq.${id}`, method: 'PATCH', body: { resolved_at: new Date().toISOString() } });
    revalidatePath('/data-health');
  }

  return (
    <Shell badges={{ '/data-health': alerts.rows.length }}>
      <PageHead title="Data health" description="Is the data we will train on still clean? Checked every night at 03:00. Internal and test accounts are never counted." />
      <LoadError error={alerts.error ?? checks.error} what="data checks" keyed={hasServiceRole} />

      <h2 style={{ margin: '18px 0 8px' }}>Open alerts ({alerts.rows.length})</h2>
      {alerts.rows.length === 0 ? <p>No open alerts.</p> : null}
      {alerts.rows.map((a) => (
        <div key={a.id} className="card" style={{ marginBottom: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <Badge value={a.check_key} tone="red" /> <span className="mono">{when(a.raised_at)}</span>
              <p style={{ margin: '6px 0' }}>{a.message}</p>
              <code className="mono">{JSON.stringify(a.detail)}</code>
            </div>
            <form action={resolve}>
              <input type="hidden" name="id" value={a.id} />
              <button className="btn ghost small" type="submit">
                Mark resolved
              </button>
            </form>
          </div>
        </div>
      ))}

      <h2 style={{ margin: '22px 0 8px' }}>Latest result of each check</h2>
      <table className="table">
        <thead>
          <tr>
            <th>Check</th>
            <th>Result</th>
            <th>For day</th>
            <th>Detail</th>
          </tr>
        </thead>
        <tbody>
          {checks.rows.map((c) => (
            <tr key={c.check_key}>
              <td className="mono">{c.check_key}</td>
              <td>
                <Badge value={c.ok ? 'passing' : 'failing'} tone={c.ok ? 'green' : 'red'} />
              </td>
              <td className="mono">{c.for_day}</td>
              <td className="mono">{JSON.stringify(c.detail)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Shell>
  );
}
