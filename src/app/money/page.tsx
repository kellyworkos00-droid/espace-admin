import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { Shell } from '@/components/shell';
import { Badge, Empty, LoadError, Notice, PageHead, SectionTitle, Table, kes, shortId, when } from '@/components/ui';
import { adminActor, passwordMatches, requireAdmin } from '@/lib/auth';
import { hasServiceRole, sb } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

/**
 * Disputes, refunds and the BnB clearing hold.
 *
 * Every action calls a database function that locks the booking, checks the
 * state, writes the ledger and the audit log. Nothing here edits a row
 * directly, and every action needs a written reason.
 */

type Issue = {
  id: string;
  booking_id: string;
  reason: string;
  description: string;
  evidence_paths: string[];
  requested_outcome: string;
  status: string;
  spacer_response: string | null;
  spacer_evidence_paths: string[];
  created_at: string;
};
type Refund = {
  id: string;
  booking_id: string;
  source: string;
  amount_kes: number;
  execute_after: string;
  status: string;
  checks: Record<string, unknown>;
  hold_reason: string | null;
  attempts: number;
  last_error: string | null;
  created_at: string;
};
type Clearing = { booking_id: string; spacer_id: string; amount_kes: number; available_at: string; status: string; frozen_reason: string | null; paid_out_at: string | null; payout_error: string | null };
type Setting = { category: string; release_hold_minutes: number; refund_window_minutes: number; rebook_credit_days: number; updated_at: string; updated_by: string | null };
type Health = { problem: string; ref: string; detail: string };
type WithdrawalRow = { id: string; profile_id: string; requested_kes: number; amount_kes: number; paid_kes: number; status: string; destination_masked: string | null; failure_reason: string | null; mpesa_receipts: string[]; legacy: boolean; created_at: string; finished_at: string | null };

const ERRORS: Record<string, string> = {
  needs_reason: 'Write a reason. Every money action is recorded with one.',
  password: 'That password is not right. Nothing changed.',
  bnb_hold: 'The BnB hold must be 60 to 120 minutes.',
  failed: 'The database refused it. Nothing changed.',
};

async function signedUrls(paths: string[]) {
  if (!paths.length || !process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return [];
  const response = await fetch(`${process.env.SUPABASE_URL}/storage/v1/object/sign/issue-evidence`, {
    method: 'POST',
    headers: { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ expiresIn: 1800, paths }),
    cache: 'no-store',
  }).catch(() => null);
  const rows = ((await response?.json().catch(() => [])) ?? []) as { signedURL?: string }[];
  return rows.map((row) => (row.signedURL ? `${process.env.SUPABASE_URL}/storage/v1${row.signedURL}` : null)).filter(Boolean) as string[];
}

async function rpc(fn: string, body: Record<string, unknown>) {
  const result = await sb(`rpc/${fn}`, { method: 'POST', body });
  if (result.error) {
    const key = Object.keys(ERRORS).find((k) => result.error?.includes(k)) ?? 'failed';
    redirect(`/money?error=${key}`);
  }
}

export default async function MoneyPage({ searchParams }: { searchParams: Promise<{ error?: string; done?: string }> }) {
  await requireAdmin();
  const params = await searchParams;

  const [issues, refunds, clearings, settings, health, withdrawals] = await Promise.all([
    sb<Issue>('booking_issues', { query: 'select=*&order=created_at.desc&limit=100' }),
    sb<Refund>('refund_requests', { query: 'select=*&order=created_at.desc&limit=100' }),
    sb<Clearing>('payout_clearings', { query: 'select=*&status=in.(clearing,frozen,available)&order=available_at.asc&limit=100' }),
    sb<Setting>('payout_settings', { query: 'select=*&order=category' }),
    sb<Health>('rpc/money_health', { method: 'POST', body: {} }),
    sb<WithdrawalRow>('withdrawals', { query: 'select=*&order=created_at.desc&limit=100' }),
  ]);
  const evidence = new Map<string, string[]>();
  for (const issue of issues.rows.filter((i) => ['open', 'spacer_responded', 'under_review'].includes(i.status))) {
    evidence.set(issue.id, await signedUrls([...(issue.evidence_paths ?? []), ...(issue.spacer_evidence_paths ?? [])]));
  }

  async function act(formData: FormData) {
    'use server';
    await requireAdmin();
    const kind = String(formData.get('kind'));
    const id = String(formData.get('id'));
    const reason = String(formData.get('reason') ?? '').trim();
    if (!reason) redirect('/money?error=needs_reason');
    const actor = `admin:${adminActor()}`;
    if (kind === 'resolve') await rpc('admin_resolve_issue', { p_issue: id, p_outcome: String(formData.get('outcome')), p_actor: actor, p_reason: reason });
    if (kind === 'approve') await rpc('admin_approve_refund_now', { p_refund: id, p_actor: actor, p_reason: reason });
    if (kind === 'hold') await rpc('admin_hold_refund', { p_refund: id, p_actor: actor, p_reason: reason });
    if (kind === 'reject') await rpc('admin_reject_refund', { p_refund: id, p_actor: actor, p_reason: reason });
    if (kind === 'freeze') await rpc('admin_freeze_clearing', { p_booking: id, p_actor: actor, p_reason: reason });
    if (kind === 'unfreeze') await rpc('admin_unfreeze_clearing', { p_booking: id, p_actor: actor, p_reason: reason });
    revalidatePath('/money');
    redirect('/money?done=1');
  }

  async function saveSettings(formData: FormData) {
    'use server';
    await requireAdmin();
    if (!passwordMatches(String(formData.get('password') ?? ''))) redirect('/money?error=password');
    const reason = String(formData.get('reason') ?? '').trim();
    if (!reason) redirect('/money?error=needs_reason');
    const category = String(formData.get('category'));
    const hold = Number(formData.get('hold'));
    if (category === 'bnb' && (hold < 60 || hold > 120)) redirect('/money?error=bnb_hold');
    await rpc('admin_set_payout_settings', {
      p_category: category,
      p_hold: hold,
      p_window: Number(formData.get('window')),
      p_days: Number(formData.get('days')),
      p_actor: `admin:${adminActor()}`,
      p_reason: reason,
    });
    revalidatePath('/money');
    redirect('/money?done=1');
  }

  const reasonInput = <input name="reason" placeholder="Reason (required)" required style={{ minWidth: 180 }} />;

  return (
    <Shell>
      <PageHead title="Disputes & refunds" description="Reported problems, refunds in their processing window, and BnB payouts in their clearing hold." />
      <LoadError error={issues.error ?? refunds.error ?? clearings.error} what="disputes" keyed={hasServiceRole} />
      {params.error ? (
        <Notice tone="error" title="Not done">
          {ERRORS[params.error] ?? ERRORS.failed}
        </Notice>
      ) : null}
      {params.done ? <Notice tone="info" title="Done">Recorded in the ledger and the audit log.</Notice> : null}
      {health.rows.length ? (
        <Notice tone="error" title={`${health.rows.length} money problem${health.rows.length === 1 ? '' : 's'}`}>
          {health.rows.map((h) => `${h.problem} (${shortId(h.ref)}) ${h.detail}`).join(' · ')}
        </Notice>
      ) : null}

      <SectionTitle count={issues.rows.filter((i) => ['open', 'spacer_responded', 'under_review'].includes(i.status)).length}>Reported problems</SectionTitle>
      <Table head={['When', 'Booking', 'Reason', 'Wants', 'Status', 'What they said', 'Spacer', 'Evidence', 'Decide']}>
        {issues.rows.length ? (
          issues.rows.map((issue) => {
            const open = ['open', 'spacer_responded', 'under_review'].includes(issue.status);
            return (
              <tr key={issue.id}>
                <td className="nowrap">{when(issue.created_at)}</td>
                <td className="mono">{shortId(issue.booking_id)}</td>
                <td>{issue.reason.replace(/_/g, ' ')}</td>
                <td>{issue.requested_outcome}</td>
                <td>
                  <Badge value={issue.status} tone={open ? 'amber' : undefined} />
                </td>
                <td style={{ maxWidth: 280 }}>{issue.description}</td>
                <td style={{ maxWidth: 220 }} className="dim">
                  {issue.spacer_response ?? '—'}
                </td>
                <td>
                  {(evidence.get(issue.id) ?? []).map((url, index) => (
                    <a key={url} href={url} target="_blank" rel="noreferrer" style={{ marginRight: 6 }}>
                      Photo {index + 1}
                    </a>
                  ))}
                </td>
                <td>
                  {open ? (
                    <form action={act} style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <input type="hidden" name="kind" value="resolve" />
                      <input type="hidden" name="id" value={issue.id} />
                      <select name="outcome" defaultValue="refund">
                        <option value="refund">Refund</option>
                        <option value="rebook">Protected credit</option>
                        <option value="reject">Reject (release continues)</option>
                      </select>
                      {reasonInput}
                      <button className="btn small" type="submit">
                        Decide
                      </button>
                    </form>
                  ) : null}
                </td>
              </tr>
            );
          })
        ) : (
          <Empty>No reports.</Empty>
        )}
      </Table>

      <SectionTitle count={refunds.rows.filter((r) => ['waiting', 'on_hold', 'checks_failed', 'approved', 'processing'].includes(r.status)).length}>Refunds</SectionTitle>
      <Table head={['Created', 'Booking', 'Source', 'Amount', 'Goes out', 'Status', 'Checks', 'Tries / error', 'Act']}>
        {refunds.rows.length ? (
          refunds.rows.map((refund) => {
            const failed = Object.entries(refund.checks ?? {}).filter(([key, value]) => value === false && key !== 'abuse_ok').map(([key]) => key);
            const actionable = ['waiting', 'on_hold', 'checks_failed', 'approved'].includes(refund.status);
            return (
              <tr key={refund.id}>
                <td className="nowrap">{when(refund.created_at)}</td>
                <td className="mono">{shortId(refund.booking_id)}</td>
                <td>{refund.source}</td>
                <td className="num">{kes(refund.amount_kes)}</td>
                <td className="nowrap">{when(refund.execute_after)}</td>
                <td>
                  <Badge value={refund.status + (refund.hold_reason ? ` · ${refund.hold_reason}` : '')} tone={refund.status === 'failed' || refund.status === 'checks_failed' ? 'red' : undefined} />
                </td>
                <td className="dim">{failed.length ? `Failed: ${failed.join(', ')}` : refund.checks?.checked_at ? 'All passed' : '—'}</td>
                <td className="dim">
                  {refund.attempts}
                  {refund.last_error ? ` · ${refund.last_error}` : ''}
                </td>
                <td>
                  {actionable ? (
                    <form action={act} style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <input type="hidden" name="id" value={refund.id} />
                      <select name="kind" defaultValue="approve">
                        <option value="approve">Approve now</option>
                        <option value="hold">Hold</option>
                        <option value="reject">Reject</option>
                      </select>
                      {reasonInput}
                      <button className="btn small" type="submit">
                        Go
                      </button>
                    </form>
                  ) : null}
                </td>
              </tr>
            );
          })
        ) : (
          <Empty>No refunds.</Empty>
        )}
      </Table>

      <SectionTitle count={clearings.rows.length}>BnB payouts in clearing</SectionTitle>
      <Table head={['Booking', 'Amount', 'Available at', 'Status', 'Paid out', 'Act']}>
        {clearings.rows.length ? (
          clearings.rows.map((row) => (
            <tr key={row.booking_id}>
              <td className="mono">{shortId(row.booking_id)}</td>
              <td className="num">{kes(row.amount_kes)}</td>
              <td className="nowrap">{when(row.available_at)}</td>
              <td>
                <Badge value={row.status + (row.frozen_reason ? ` · ${row.frozen_reason}` : '')} tone={row.status === 'frozen' ? 'amber' : undefined} />
              </td>
              <td className="dim">{row.paid_out_at ? when(row.paid_out_at) : row.payout_error ?? '—'}</td>
              <td>
                {row.status === 'clearing' || row.status === 'frozen' ? (
                  <form action={act} style={{ display: 'flex', gap: 6 }}>
                    <input type="hidden" name="kind" value={row.status === 'clearing' ? 'freeze' : 'unfreeze'} />
                    <input type="hidden" name="id" value={row.booking_id} />
                    {reasonInput}
                    <button className="btn small" type="submit">
                      {row.status === 'clearing' ? 'Freeze' : 'Unfreeze'}
                    </button>
                  </form>
                ) : null}
              </td>
            </tr>
          ))
        ) : (
          <Empty>Nothing clearing.</Empty>
        )}
      </Table>

      <SectionTitle count={withdrawals.rows.filter((w) => w.status === 'processing').length}>Spacer withdrawals</SectionTitle>
      <div className="dim" style={{ marginBottom: 8 }}>
        eConfirm pays one booking&rsquo;s escrow at a time. Anything still processing after 15 minutes is checked with eConfirm and settled; after 2 hours it shows above as a problem.
      </div>
      <Table head={['Requested', 'Spacer', 'Asked', 'Sent', 'Paid', 'To', 'Status', 'Receipt / reason']}>
        {withdrawals.rows.length ? (
          withdrawals.rows.map((w) => (
            <tr key={w.id}>
              <td className="nowrap">{when(w.created_at)}</td>
              <td className="mono">{shortId(w.profile_id)}</td>
              <td className="num">{kes(w.requested_kes)}</td>
              <td className="num">{kes(w.amount_kes)}</td>
              <td className="num">{kes(w.paid_kes)}</td>
              <td>{w.destination_masked ?? '—'}</td>
              <td>
                <Badge value={w.legacy ? `${w.status} · before the ledger` : w.status} tone={w.status === 'failed' ? 'red' : w.status === 'processing' ? 'amber' : undefined} />
              </td>
              <td className="dim">{w.mpesa_receipts?.join(', ') || w.failure_reason || '—'}</td>
            </tr>
          ))
        ) : (
          <Empty>No withdrawals.</Empty>
        )}
      </Table>

      <SectionTitle>Timings</SectionTitle>
      <div className="dim" style={{ marginBottom: 8 }}>
        Each booking keeps the timings it was paid under. A change here applies to new payments only.
      </div>
      <Table head={['Type', 'Release hold (min)', 'Refund window (min)', 'Credit days', 'Last change', 'Change']}>
        {settings.rows.map((row) => (
          <tr key={row.category}>
            <td>{row.category}</td>
            <td className="num">{row.release_hold_minutes}</td>
            <td className="num">{row.refund_window_minutes}</td>
            <td className="num">{row.rebook_credit_days}</td>
            <td className="dim">
              {when(row.updated_at)} {row.updated_by ?? ''}
            </td>
            <td>
              <form action={saveSettings} style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <input type="hidden" name="category" value={row.category} />
                <input name="hold" type="number" min={row.category === 'bnb' ? 60 : 0} max={120} defaultValue={row.release_hold_minutes} style={{ width: 70 }} />
                <input name="window" type="number" min={60} max={120} defaultValue={row.refund_window_minutes} style={{ width: 70 }} />
                <input name="days" type="number" min={1} max={60} defaultValue={row.rebook_credit_days} style={{ width: 60 }} />
                {reasonInput}
                <input name="password" type="password" placeholder="Admin password" required />
                <button className="btn small" type="submit">
                  Save
                </button>
              </form>
            </td>
          </tr>
        ))}
      </Table>
    </Shell>
  );
}
