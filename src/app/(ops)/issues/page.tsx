import { revalidatePath } from 'next/cache';
import Link from 'next/link';
import { redirect } from 'next/navigation';

import { RefundPanel, allPass, type RefundView } from '@/components/ops/refund-panel';
import { Empty, ErrorNote, Pill, Tabs, btn } from '@/components/ops/ui';
import { actorOf, opsFor, requireOps, stepUp } from '@/lib/ops/auth';
import { audit, opsIssueDetail, opsIssueList, type IssueDetail } from '@/lib/ops/data';
import { clock, until } from '@/lib/ops/format';
import { signedUrls } from '@/lib/queries';
import { rpc, sb } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

const TABS = [
  ['window', 'In refund window'],
  ['hold', 'On hold'],
  ['issues', 'Open issues'],
  ['refunded', 'Refunded'],
] as const;

const REASONS: Record<string, string> = {
  not_as_listed: 'Not as listed',
  no_access: 'No access',
  unsafe: 'Unsafe',
  dirty: 'Not clean',
  other: 'Other',
};

function label(reason: string | null | undefined) {
  return reason ? (REASONS[reason] ?? reason.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())) : null;
}

async function viewOf(d: IssueDetail): Promise<RefundView> {
  const r = (d.refund ?? {}) as Record<string, unknown>;
  const i = (d.issue ?? {}) as Record<string, unknown>;
  const checks = (r.checks ?? {}) as Record<string, unknown>;
  const math = (d.refund_math ?? {}) as Record<string, number>;
  const breakdown = ((r.breakdown as Record<string, number>) ?? math) as Record<string, number>;
  const paths = (i.evidence_paths as string[] | null) ?? [];
  const evidence = paths.length ? [...(await signedUrls('issue-evidence', paths, 300)).values()] : [];
  const history30 = Number(checks.recent_refunds ?? 0);
  const b = d.booking;
  const lines = [
    breakdown.rent ? { label: b?.category === 'bnb' ? 'Nights' : 'First month’s rent', kes: Number(breakdown.rent) } : null,
    breakdown.nightly_total ? { label: 'Nights', kes: Number(breakdown.nightly_total) } : null,
    breakdown.deposit ? { label: 'Deposit', kes: Number(breakdown.deposit) } : null,
    breakdown.guest_fee ? { label: 'Service fee', kes: Number(breakdown.guest_fee) } : null,
  ].filter(Boolean) as { label: string; kes: number }[];
  return {
    title: `${d.tenant?.name ?? 'Tenant'} · ${d.listing?.title ?? 'Booking'}`,
    subtitle: `Booking #${b?.short ?? '—'} · ${b?.category === 'bnb' ? 'short stay' : (b?.category ?? '')} · paid ${clock(b?.paid_at)}${b?.move_in ? ` · move-in ${new Date(b.move_in).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : ''} · Spacer: ${d.spacer?.name ?? '—'}${d.spacer?.kind ? ` (${d.spacer.kind.replace(/_/g, ' ')})` : ''}`,
    endsAt: (r.execute_after as string) ?? null,
    status: (r.status as string) ?? null,
    reason: label(i.reason as string),
    report: (i.description as string) ?? null,
    evidence,
    choice: i.requested_outcome === 'rebook' ? 'Find another place' : i.requested_outcome ? 'Get a refund' : r.source === 'credit' ? 'Credit to refund' : null,
    spacerReply: (i.spacer_response as string) ?? null,
    spacerName: d.spacer?.name ?? null,
    disputed: i.status === 'spacer_responded' || r.status === 'on_hold',
    history: `${d.listing?.bookings ?? 0} bookings · ${d.listing?.upheld_issues ?? 0} upheld issues`,
    photoGps: d.listing ? `Photo GPS: ${d.listing.photos_near_pin} of ${d.listing.photos} within 100 m of the pin${d.listing.photos && d.listing.photos_near_pin === d.listing.photos ? ' ✓' : ''}` : '',
    checks: {
      escrow_held: checks.escrow_held === true,
      settled: d.payment_settled,
      single_live_refund: checks.single_live_refund === true,
      amount_ok: checks.amount_ok === true,
      abuse_ok: checks.abuse_ok === true,
      history_30d: history30,
    },
    escrowKes: Number(b?.escrow_balance ?? 0),
    lines,
    totalKes: Number(r.amount_kes ?? math.cash_kes ?? 0),
    destination: b?.payer_phone_masked ?? null,
    providerFeeKept: Number(breakdown.provider_fee_kept ?? math.provider_fee_kept ?? 0),
  };
}

/** Issues & refunds (redesign §3.4). */
export default async function IssuesPage({ searchParams }: { searchParams: Promise<{ tab?: string; open?: string; done?: string; error?: string }> }) {
  const ops = await requireOps('/issues', ['finance', 'support']);
  const params = await searchParams;
  const tab = TABS.some(([k]) => k === params.tab) ? params.tab! : 'window';
  const list = await opsIssueList(tab);
  const rows = list.data?.rows ?? [];
  const focusKey = params.open && rows.some((r) => r.key === params.open || r.refund_id === params.open) ? params.open : rows[0]?.key;
  const focus = rows.find((r) => r.key === focusKey || r.refund_id === focusKey);
  const detail = focus ? await opsIssueDetail(focus.refund_id, focus.issue_id) : null;
  const view = detail?.data ? await viewOf(detail.data) : null;
  const canMoney = ops.role === 'owner' || ops.role === 'finance';
  const stepped = ops.lastTotpAt !== null && Date.now() - ops.lastTotpAt < 10 * 60 * 1000;

  async function act(formData: FormData) {
    'use server';
    const kind = String(formData.get('kind') ?? '');
    const ops = await opsFor(kind === 'resolve' ? ['finance', 'support'] : ['finance']);
    const refund = String(formData.get('refund') ?? '');
    const issue = String(formData.get('issue') ?? '');
    const reason = String(formData.get('reason') ?? '').trim();
    const back = `/issues?tab=${tab}&open=${encodeURIComponent(refund || `issue:${issue}`)}`;
    if (!reason) redirect(`${back}&error=${encodeURIComponent('Every action needs a reason.')}`);
    const actor = actorOf(ops);
    let res: { error: string | null } = { error: null };
    if (kind === 'approve') {
      const code = String(formData.get('code') ?? '').replace(/\D/g, '');
      const ok = await stepUp(ops, code || undefined);
      if (!ok.ok) redirect(`${back}&error=${encodeURIComponent(ok.error ?? 'Confirm with your authenticator code.')}`);
      res = await rpc('admin_approve_refund_now', { p_refund: refund, p_actor: actor, p_reason: reason });
    } else if (kind === 'hold') res = await rpc('admin_hold_refund', { p_refund: refund, p_actor: actor, p_reason: reason });
    else if (kind === 'reject') res = await rpc('admin_reject_refund', { p_refund: refund, p_actor: actor, p_reason: reason });
    else if (kind === 'recheck') res = await rpc('refund_preflight', { p_refund: refund });
    else if (kind === 'resolve') res = await rpc('admin_resolve_issue', { p_issue: issue, p_outcome: String(formData.get('outcome') ?? ''), p_actor: actor, p_reason: reason });
    if (res.error) redirect(`${back}&error=${encodeURIComponent(res.error)}`);
    if (kind === 'recheck') await audit(actor, 'refund_checks_rerun', { refund, reason });
    revalidatePath('/issues');
    redirect(`/issues?tab=${tab}&done=${kind}`);
  }

  const counts = list.data?.counts;
  const passing = view ? allPass(view.checks) && view.status !== 'checks_failed' : false;

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 md:px-6">
        <div className="flex flex-wrap items-center gap-3.5">
          <h1 className="m-0 text-[16px] font-semibold">Issues &amp; refunds</h1>
          <Tabs label="Status" items={TABS.map(([k, l]) => ({ href: `/issues?tab=${k}`, label: l, count: counts?.[k as keyof typeof counts] ?? 0, active: tab === k }))} />
        </div>
      </header>
      {list.error ? (
        <div className="p-6">
          <ErrorNote what="issues" error={list.error} />
        </div>
      ) : null}
      {params.done ? <p className="mx-6 mt-4 mb-0 rounded-[8px] bg-green-soft px-3 py-2 text-green-light">Done. Recorded with your reason in the audit log.</p> : null}
      {params.error ? <p role="alert" className="mx-6 mt-4 mb-0 rounded-[8px] bg-red-soft px-3 py-2 text-red">{params.error}</p> : null}

      <div className="flex flex-1 flex-wrap">
        <section aria-label="Queue" className="w-full border-border md:max-w-[300px] md:flex-[1_1_260px] md:border-r">
          {rows.length === 0 ? <Empty title="Nothing here." line={tab === 'window' ? 'No refund is waiting in its window.' : 'Nothing in this list.'} /> : null}
          {rows.map((r) => {
            const on = r.key === focus?.key;
            return (
              <Link
                key={r.key}
                href={`/issues?tab=${tab}&open=${encodeURIComponent(r.refund_id ?? r.key)}`}
                scroll={false}
                className={`ops-row flex flex-col gap-1 border-b border-raised px-4 py-3 text-text no-underline ${on ? 'bg-green-soft shadow-[inset_3px_0_0_#2BB38A]' : ''}`}
              >
                <div className="flex justify-between gap-2">
                  <span className="font-semibold">
                    {r.tenant} · {r.listing}
                  </span>
                  {r.refund_status === 'on_hold' ? (
                    <Pill tone="red" className="text-[11px]">On hold</Pill>
                  ) : r.ends_at && tab === 'window' ? (
                    <Pill tone="amber" className="num text-[11px]">{until(r.ends_at)}</Pill>
                  ) : (
                    <Pill tone="grey" className="text-[11px]">{r.refund_status ? r.refund_status.replace(/_/g, ' ') : 'Issue'}</Pill>
                  )}
                </div>
                <span className="text-muted">
                  {label(r.reason) ?? 'Issue'}
                  {r.amount_kes ? ` · refund KES ${r.amount_kes.toLocaleString('en-KE')}` : ''}
                </span>
              </Link>
            );
          })}
        </section>

        {view && focus ? (
          <RefundPanel
            v={view}
            actions={
              <form action={act} className="flex flex-wrap items-center gap-2 rounded-[12px] border border-border bg-card px-3.5 py-3">
                <input type="hidden" name="refund" value={focus.refund_id ?? ''} />
                <input type="hidden" name="issue" value={focus.issue_id ?? ''} />
                <label className="flex flex-[1_1_220px]">
                  <span className="sr-only">Reason</span>
                  <input name="reason" required placeholder="Reason (required)" className={btn.input + ' flex-1'} />
                </label>
                {focus.refund_id ? (
                  <>
                    {canMoney && !stepped ? (
                      <label className="flex">
                        <span className="sr-only">Authenticator code</span>
                        <input name="code" inputMode="numeric" maxLength={6} placeholder="2FA code" className={btn.input + ' num w-[110px]'} />
                      </label>
                    ) : null}
                    <button type="submit" name="kind" value="approve" disabled={!passing || !canMoney} className={btn.primary} title={passing ? undefined : 'Every safety check must pass first'}>
                      Refund now
                    </button>
                    <button type="submit" name="kind" value="hold" disabled={!canMoney} className={btn.secondary}>
                      Hold for review
                    </button>
                    <button type="submit" name="kind" value="reject" disabled={!canMoney} className={btn.danger}>
                      Reject (keep in escrow)
                    </button>
                    <button type="submit" name="kind" value="recheck" className={btn.secondary}>
                      Re-run checks
                    </button>
                  </>
                ) : (
                  <>
                    <select name="outcome" className={btn.input} defaultValue="refund" aria-label="Outcome">
                      <option value="refund">Refund the tenant</option>
                      <option value="rebook">Find another place (credit)</option>
                      <option value="reject">Reject the issue</option>
                    </select>
                    <button type="submit" name="kind" value="resolve" className={btn.primary}>
                      Resolve issue
                    </button>
                  </>
                )}
                <span className="ml-auto text-[12px] text-muted">{!passing && focus.refund_id ? 'Refund now unlocks when every check passes · ' : ''}Every action needs a reason and goes to the audit log</span>
              </form>
            }
          />
        ) : null}
      </div>
    </>
  );
}
