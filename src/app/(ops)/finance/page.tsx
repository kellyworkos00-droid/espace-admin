import Link from 'next/link';

import { DailyNetChart } from '@/components/ops/charts';
import { Drawer } from '@/components/ops/drawer';
import { PageHeader } from '@/components/ops/frame';
import { CountUp } from '@/components/ops/kpi';
import { Card, CardTitle, ErrorNote, MoneyRow, Pill, RangeTabs, btn } from '@/components/ops/ui';
import { requireOps } from '@/lib/ops/auth';
import { opsBookingSplit, opsFinance, opsLedger, opsLedgerTxn, opsRewardsReport, type BookingSplit, type LedgerRow, type RewardsReport } from '@/lib/ops/data';
import { change, clock, kes, signed } from '@/lib/ops/format';

export const dynamic = 'force-dynamic';

const TYPE_LABEL: Record<string, [string, 'green' | 'amber' | 'grey' | 'ink']> = {
  collection: ['pay-in', 'green'],
  release_clearing: ['release (BnB)', 'ink'],
  release_available: ['release', 'ink'],
  release: ['release', 'ink'],
  clearing_matured: ['cleared', 'ink'],
  refund: ['refund', 'amber'],
  refund_sent: ['refund', 'amber'],
  refund_payable: ['refund', 'amber'],
  reversal: ['reversal', 'grey'],
  withdrawal_requested: ['Spacer withdrawal', 'ink'],
  host_withdrawal: ['Spacer withdrawal', 'ink'],
  platform_withdrawal: ['CEO withdrawal', 'amber'],
  moved_to_credit: ['credit', 'grey'],
  release_rent: ['rent released', 'ink'],
  release_deposit: ['deposit released', 'ink'],
  agent_reward: ['agent reward', 'green'],
  platform_fee: ['E-Space fee', 'green'],
  provider_fee: ['provider fee', 'amber'],
  agent_reward_unlocked: ['reward unlocked', 'green'],
  agent_reward_expired: ['reward expired', 'grey'],
  agent_reward_paid: ['reward paid', 'ink'],
};

const ACCOUNT_LABEL: Record<string, string> = {
  platform: 'E-Space revenue',
  provider_fees: 'Provider fees',
  tenant_escrow: 'escrow',
  deposit_hold: 'deposit held',
  host: 'Spacer available',
  host_clearing: 'Spacer clearing',
  host_withdrawing: 'Spacer withdrawing',
  provider_clearing: 'leaving to M-Pesa/bank',
  reward_pending: 'reward pending',
  reward_payout: 'reward owed (to send)',
};

function rowLabel(r: LedgerRow) {
  const t = TYPE_LABEL[r.type] ?? [r.type.replace(/_/g, ' '), 'grey'];
  return t;
}

const PAGE = 25;

/** Finance (redesign §3.5). */
export default async function FinancePage({ searchParams }: { searchParams: Promise<{ range?: string; q?: string; page?: string; txn?: string }> }) {
  await requireOps('/finance', ['finance']);
  const params = await searchParams;
  const range = [7, 30, 90].includes(Number(params.range)) ? Number(params.range) : 30;
  const page = Math.max(0, Number(params.page ?? 0) || 0);
  const q = (params.q ?? '').trim();
  const [fin, ledger, txn, rewards] = await Promise.all([opsFinance(range), opsLedger(q || null, PAGE, page * PAGE), params.txn ? opsLedgerTxn(params.txn) : Promise.resolve(null), opsRewardsReport()]);
  const splitBooking = txn?.data?.lines.find((l) => l.booking_id)?.booking_id ?? null;
  const split = splitBooking ? await opsBookingSplit(splitBooking) : null;
  const f = fin.data;
  const listHref = (extra: Record<string, string | number | undefined> = {}) => {
    const sp = new URLSearchParams();
    sp.set('range', String(range));
    if (q) sp.set('q', q);
    if (page) sp.set('page', String(page));
    for (const [k, v] of Object.entries(extra)) if (v !== undefined) sp.set(k, String(v));
    return `/finance?${sp.toString()}`;
  };

  if (!f) {
    return (
      <>
        <PageHeader crumb="Money" title="Finance" />
        <div className="p-7">
          <ErrorNote what="finance" error={fin.error ?? 'no data'} />
        </div>
      </>
    );
  }

  const rec = f.reconciliation;
  const matched = rec.ledger_unbalanced === 0 && rec.money_health.length === 0 && rec.pay_ins === rec.pay_ins_matched && rec.payouts === rec.payouts_matched;
  const feePct = f.revenue ? Math.round((f.provider_fees / f.revenue) * 100) : 0;
  const cats = [
    ['short_stay', 'Short stays', '#7CE3C0'],
    ['rental', 'Rentals', '#1E8F6E'],
    ['commercial', 'Commercial', '#F5B547'],
  ] as const;
  const catTotal = cats.reduce((s, [k]) => s + Number(f.by_category[k === 'short_stay' ? 'bnb' : k] ?? 0), 0);
  const revChange = change(f.revenue, f.revenue_prev);
  const netChange = change(f.net, f.net_prev);

  return (
    <>
      <PageHeader crumb="Money" title="Finance">
        <RangeTabs base="/finance" value={range} />
        <a href={`/api/ops/ledger.csv${q ? `?q=${encodeURIComponent(q)}` : ''}`} className={btn.secondary + ' py-[7px]'}>
          Export CSV
        </a>
        <Link href="/withdraw" className={btn.primary + ' py-2'}>
          Withdraw revenue
        </Link>
      </PageHeader>

      <div className="flex w-full max-w-[1240px] flex-col gap-[18px] px-4 pt-6 pb-10 md:px-7">
        <div className="flex flex-wrap items-end justify-between gap-2.5">
          <div>
            <h1 className="m-0 text-[22px] font-semibold tracking-[-0.01em]">Finance</h1>
            <p className="mt-1 mb-0 text-muted">All amounts in KES · last {range} days</p>
          </div>
          {matched ? (
            <span className="flex items-center gap-2 rounded-[8px] bg-green-soft px-3 py-1.5 text-green-light">
              <span className="h-2 w-2 rounded-full bg-green" />
              Ledger matches eConfirm · checked {clock(rec.checked_at)}
            </span>
          ) : (
            <a href="#reconciliation" className="flex items-center gap-2 rounded-[8px] bg-amber-soft px-3 py-1.5 text-amber no-underline">
              <span className="h-2 w-2 rounded-full bg-amber" />
              Ledger and eConfirm don’t match · open reconciliation
            </a>
          )}
        </div>

        <section aria-label="Money summary" className="num grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <Card className="flex flex-col gap-1.5 p-4">
            <div className="flex justify-between">
              <span className="text-muted">Platform revenue</span>
              {revChange !== null ? <span className={`font-semibold ${revChange >= 0 ? 'text-green-light' : 'text-amber'}`}>{revChange >= 0 ? '▲' : '▼'} {Math.abs(revChange)}%</span> : null}
            </div>
            <span className="text-[26px] font-semibold tracking-[-0.01em]"><CountUp value={f.revenue} money /></span>
            <span className="text-[12px] text-faint">Service fees + host fees + E-Space share</span>
          </Card>
          <Card className="flex flex-col gap-1.5 p-4">
            <div className="flex justify-between">
              <span className="text-muted">eConfirm fees</span>
              <span className="font-semibold text-amber">{feePct}% of revenue</span>
            </div>
            <span className="text-[26px] font-semibold tracking-[-0.01em]"><CountUp value={f.provider_fees} money /></span>
            <span className="text-[12px] text-faint">1% of every pay-in, deposits included</span>
          </Card>
          <Card className="flex flex-col gap-1.5 p-4">
            <div className="flex justify-between">
              <span className="text-muted">Net revenue</span>
              {netChange !== null ? <span className={`font-semibold ${netChange >= 0 ? 'text-green-light' : 'text-amber'}`}>{netChange >= 0 ? '▲' : '▼'} {Math.abs(netChange)}%</span> : null}
            </div>
            <span className="text-[26px] font-semibold tracking-[-0.01em]"><CountUp value={f.net} money /></span>
            <span className="text-[12px] text-faint">Revenue minus eConfirm fees</span>
          </Card>
          <Card className="flex flex-col gap-1.5 p-4">
            <span className="text-muted">Held in escrow</span>
            <span className="text-[26px] font-semibold tracking-[-0.01em]"><CountUp value={f.escrow_kes} money /></span>
            <span className="text-[12px] text-faint">{f.escrow_bookings} bookings waiting for move-in or check-out</span>
          </Card>
          <Card className="flex flex-col gap-1.5 p-4">
            <span className="text-muted">Reserved for possible refunds</span>
            <span className="text-[26px] font-semibold tracking-[-0.01em] text-amber"><CountUp value={f.withdraw.reserved_kes} money /></span>
            <span className="text-[12px] text-faint">Fees on bookings that could still be refunded</span>
          </Card>
          <div className="flex flex-col gap-1.5 rounded-[12px] border border-green-dark bg-green-soft p-4">
            <span className="text-green-light">Available to withdraw</span>
            <span className="text-[26px] font-semibold tracking-[-0.01em]"><CountUp value={f.withdraw.available_kes} money /></span>
            <Link href="/withdraw" className="font-semibold text-green-light no-underline hover:underline">
              Withdraw to M-Pesa or bank →
            </Link>
          </div>
        </section>

        <section className="grid grid-cols-1 gap-3 xl:grid-cols-3">
          <Card className="flex flex-col gap-3 p-4 xl:col-span-2">
            <CardTitle>Daily net revenue</CardTitle>
            <DailyNetChart data={f.daily} />
          </Card>
          <Card className="flex flex-col gap-3.5 p-4">
            <CardTitle>Where revenue comes from</CardTitle>
            <div aria-hidden="true" className="flex h-3 gap-0.5 overflow-hidden rounded-[6px] bg-raised">
              {cats.map(([k, , color]) => {
                const v = Number(f.by_category[k === 'short_stay' ? 'bnb' : k] ?? 0);
                return catTotal ? <div key={k} style={{ width: `${(v / catTotal) * 100}%`, background: color }} /> : null;
              })}
            </div>
            <div className="num flex flex-col gap-2">
              {cats.map(([k, label, color]) => {
                const v = Number(f.by_category[k === 'short_stay' ? 'bnb' : k] ?? 0);
                return (
                  <div key={k} className="flex justify-between">
                    <span>
                      <span className="mr-2 inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: color }} />
                      {label}
                    </span>
                    <span>
                      {kes(v)} · {catTotal ? Math.round((v / catTotal) * 100) : 0}%
                    </span>
                  </div>
                );
              })}
            </div>
            <div id="reconciliation" className="flex flex-col gap-2 border-t border-border pt-3">
              <span className="font-semibold">Reconciliation · today</span>
              <MoneyRow label="Pay-ins matched" value={`${rec.pay_ins_matched} of ${rec.pay_ins} ${rec.pay_ins === rec.pay_ins_matched ? '✓' : '✗'}`} tone={rec.pay_ins === rec.pay_ins_matched ? 'green' : 'red'} />
              <MoneyRow label="Payouts matched" value={`${rec.payouts_matched} of ${rec.payouts} ${rec.payouts === rec.payouts_matched ? '✓' : '✗'}`} tone={rec.payouts === rec.payouts_matched ? 'green' : 'red'} />
              <MoneyRow label="Unbalanced ledger transactions" value={rec.ledger_unbalanced} tone={rec.ledger_unbalanced ? 'red' : undefined} />
              {rec.money_health.map((h) => (
                <span key={h.ref + h.problem} className="rounded-[8px] bg-red-soft px-2.5 py-1.5 text-[12px] text-red">
                  {h.problem.replace(/_/g, ' ')} · {h.detail}
                </span>
              ))}
            </div>
          </Card>
        </section>

        {rewards.data ? <RewardsSection report={rewards.data} /> : null}

        <section className="overflow-hidden rounded-[12px] border border-border bg-card">
          <form className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3.5" action="/finance">
            <h2 className="m-0 text-[14px] font-semibold">Ledger · latest entries</h2>
            <input type="hidden" name="range" value={range} />
            <label className="flex">
              <span className="sr-only">Search ledger</span>
              <input name="q" defaultValue={q} placeholder="Booking ID, name or M-Pesa code" className={btn.input + ' w-[260px]'} />
            </label>
          </form>
          <div className="overflow-x-auto">
            <table className="num w-full min-w-[760px] border-collapse">
              <thead>
                <tr className="text-left text-[12px] text-faint">
                  {['Time', 'Booking', 'Type', 'Account', 'Amount'].map((h, i) => (
                    <th key={h} className={`border-b border-raised px-4 py-2.5 font-normal ${i === 4 ? 'text-right' : ''}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(ledger.data?.rows ?? []).map((r) => {
                  const [t, tone] = rowLabel(r);
                  return (
                    <tr key={r.id} className="ops-row">
                      <td className="border-b border-raised px-4 py-2.5 text-muted">
                        <Link href={listHref({ txn: r.txn_id })} scroll={false} className="text-muted no-underline">
                          {clock(r.created_at)}
                        </Link>
                      </td>
                      <td className="border-b border-raised px-4 py-2.5">
                        <Link href={listHref({ txn: r.txn_id })} scroll={false} className="text-text no-underline">
                          {r.booking_id ? `#${r.booking_id.slice(0, 8).toUpperCase()}` : 'n/a'}
                        </Link>
                      </td>
                      <td className="border-b border-raised px-4 py-2.5">
                        <Pill tone={tone}>{t}</Pill>
                      </td>
                      <td className="border-b border-raised px-4 py-2.5 text-muted">
                        {ACCOUNT_LABEL[r.owner_type] ?? r.owner_type}
                        {r.owner_name ? ` · ${r.owner_name}` : ''}
                        {r.listing ? ` · ${r.listing}` : ''}
                      </td>
                      <td className={`border-b border-raised px-4 py-2.5 text-right ${r.owner_type === 'platform' && r.amount > 0 ? 'text-green-light' : r.owner_type === 'provider_fees' ? 'text-amber' : ''}`}>{signed(r.amount)}</td>
                    </tr>
                  );
                })}
                {(ledger.data?.rows ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-muted">
                      {q ? 'No ledger entries match.' : 'The ledger has no entries yet. They appear when money is released or withdrawn.'}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
          {(ledger.data?.total ?? 0) > PAGE ? (
            <div className="flex items-center justify-between px-4 py-3 text-muted">
              <span className="num">
                {page * PAGE + 1}–{Math.min((page + 1) * PAGE, ledger.data!.total)} of {ledger.data!.total}
              </span>
              <div className="flex gap-2">
                {page > 0 ? <Link href={listHref({ page: page - 1 })} className={btn.secondary + ' py-1.5'}>Newer</Link> : null}
                {(page + 1) * PAGE < ledger.data!.total ? <Link href={listHref({ page: page + 1 })} className={btn.secondary + ' py-1.5'}>Older</Link> : null}
              </div>
            </div>
          ) : null}
        </section>
      </div>

      {txn?.data ? (
        <Drawer title={`Ledger transaction · ${(TYPE_LABEL[txn.data.txn.type]?.[0] ?? txn.data.txn.type).replace(/^./, (c) => c.toUpperCase())}`} closeHref={listHref()}>
          <div className="num flex flex-col gap-1 text-muted">
            <span>{new Date(txn.data.txn.created_at).toLocaleString('en-GB', { timeZone: 'Africa/Nairobi' })} EAT</span>
            <span>Reference {txn.data.txn.reference ?? '—'}{txn.data.txn.provider_ref ? ` · eConfirm ${txn.data.txn.provider_ref}` : ''}</span>
            <span>By {txn.data.txn.created_by ?? 'system'}</span>
          </div>
          <Card className="num flex flex-col gap-2 p-3.5">
            <span className="font-semibold">Both sides of the entry</span>
            {txn.data.lines.map((l, i) => (
              <MoneyRow key={i} label={`${ACCOUNT_LABEL[l.account] ?? l.account}${l.owner ? ` · ${l.owner}` : ''}`} value={signed(l.amount)} tone={l.amount > 0 ? 'green' : undefined} />
            ))}
            <MoneyRow border strong label="Sum (must be 0)" value={`${signed(txn.data.sum)} ${txn.data.sum === 0 ? '✓' : '✗'}`} tone={txn.data.sum === 0 ? 'green' : 'red'} />
          </Card>
          {split?.data ? <SplitCard split={split.data} /> : null}
        </Drawer>
      ) : null}
    </>
  );
}

const KES = (n: number | null | undefined) => `KES ${Math.round(n ?? 0).toLocaleString('en-KE')}`;

/** Finance -> Rewards (fee model v2): paid, to send, pending (and expiring soon), expired; by agent and by month; E-Space net. */
function RewardsSection({ report }: { report: RewardsReport }) {
  const t = report.totals;
  const p = report.platform;
  return (
    <section className="flex flex-col gap-3" aria-label="Rewards report">
      <h2 className="m-0 text-[15px] font-semibold">Rewards</h2>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {[
          ['Paid to agents', t.paid_kes, 'In agents\' wallets or sent'],
          ['To send by hand', t.to_send_kes, 'Unlocked or attributed; not in an escrow'],
          ['Waiting for ID', t.pending_kes, `${KES(t.expiring_soon_kes)} expire within 14 days`],
          ['Expired', t.expired_kes, 'Kept by E-Space after 90 days'],
          ['E-Space net', p.net_kes, 'After rewards and provider fees'],
        ].map(([label, value, line]) => (
          <Card key={String(label)} className="flex flex-col gap-1 p-4">
            <span className="text-[12px] text-muted">{label}</span>
            <span className="num text-[20px] font-semibold">{KES(Number(value))}</span>
            <span className="text-[12px] text-faint">{line}</span>
          </Card>
        ))}
      </div>
      <Card className="num flex flex-col gap-2 p-4">
        <CardTitle>E-Space after rewards (v2 bookings released)</CardTitle>
        <MoneyRow label="Service and host fees" value={KES(p.service_and_host_fees_kes)} />
        <MoneyRow label="Agent rewards" value={`− ${KES(p.rewards_kes)}`} />
        <MoneyRow label="Expired rewards kept" value={KES(p.expired_rewards_kept_kes)} />
        <MoneyRow label="Provider fees (eConfirm)" value={`− ${KES(p.provider_fees_kes)}`} tone="amber" />
        <MoneyRow border strong label="E-Space net" value={KES(p.net_kes)} tone="green" />
      </Card>
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <Card className="flex flex-col gap-2 p-4">
          <CardTitle>By agent</CardTitle>
          <table className="num w-full border-collapse text-[13px]">
            <thead><tr className="text-left text-faint">{['Agent', 'ID', 'Move-ins', 'Paid', 'To send', 'Waiting', 'Expired'].map((h) => <th key={h} className="border-b border-raised px-2 py-1.5 font-medium">{h}</th>)}</tr></thead>
            <tbody>
              {report.by_agent.map((a) => (
                <tr key={a.agent_id}>
                  <td className="border-b border-raised px-2 py-1.5">{a.name ?? a.agent_id.slice(0, 8)}</td>
                  <td className="border-b border-raised px-2 py-1.5"><Pill tone={a.id_status === 'verified' ? 'green' : 'amber'}>{a.id_status === 'verified' ? 'verified' : 'not yet'}</Pill></td>
                  <td className="border-b border-raised px-2 py-1.5">{a.move_ins}</td>
                  <td className="border-b border-raised px-2 py-1.5">{KES(a.paid_kes)}</td>
                  <td className="border-b border-raised px-2 py-1.5">{KES(a.to_send_kes)}</td>
                  <td className="border-b border-raised px-2 py-1.5">{KES(a.pending_kes)}</td>
                  <td className="border-b border-raised px-2 py-1.5">{KES(a.expired_kes)}</td>
                </tr>
              ))}
              {report.by_agent.length === 0 ? <tr><td colSpan={7} className="px-2 py-6 text-center text-muted">No rewards yet. They appear when a tenant moves into an agent&rsquo;s listing.</td></tr> : null}
            </tbody>
          </table>
        </Card>
        <Card className="flex flex-col gap-2 p-4">
          <CardTitle>By month</CardTitle>
          <table className="num w-full border-collapse text-[13px]">
            <thead><tr className="text-left text-faint">{['Month', 'Move-ins', 'Paid', 'To send', 'Waiting', 'Expired'].map((h) => <th key={h} className="border-b border-raised px-2 py-1.5 font-medium">{h}</th>)}</tr></thead>
            <tbody>
              {report.by_month.map((m) => (
                <tr key={m.month}>
                  <td className="border-b border-raised px-2 py-1.5">{m.month}</td>
                  <td className="border-b border-raised px-2 py-1.5">{m.move_ins}</td>
                  <td className="border-b border-raised px-2 py-1.5">{KES(m.paid_kes)}</td>
                  <td className="border-b border-raised px-2 py-1.5">{KES(m.to_send_kes)}</td>
                  <td className="border-b border-raised px-2 py-1.5">{KES(m.pending_kes)}</td>
                  <td className="border-b border-raised px-2 py-1.5">{KES(m.expired_kes)}</td>
                </tr>
              ))}
              {report.by_month.length === 0 ? <tr><td colSpan={6} className="px-2 py-6 text-center text-muted">Nothing yet.</td></tr> : null}
            </tbody>
          </table>
        </Card>
      </div>
      {report.to_send.length > 0 ? (
        <Card className="flex flex-col gap-2 p-4">
          <CardTitle>To send by hand</CardTitle>
          <p className="m-0 text-[12px] text-muted">eConfirm has no payout API: these rewards were not inside an escrow (the agent verified after checkout, or the tenant was attributed to another agent). Send by M-Pesa, then record the receipt.</p>
          {report.to_send.map((r) => (
            <MoneyRow key={r.id} label={`${r.name ?? r.agent_id.slice(0, 8)} · booking #${r.booking_id.slice(0, 8).toUpperCase()}`} value={KES(r.amount_kes)} />
          ))}
        </Card>
      ) : null}
    </section>
  );
}

/** The ledger drawer: the booking's fee snapshot split (Spacer / agent / E-Space / provider). */
function SplitCard({ split }: { split: BookingSplit }) {
  const s = split.snapshot?.split;
  return (
    <Card className="num flex flex-col gap-2 p-3.5">
      <span className="font-semibold">Booking split · {split.fee_model_version === 'v2' ? `fee model v2 · ${split.spacer_kind ?? ''}` : 'fee model v1 (old 5%)'}</span>
      {s ? (
        <>
          <MoneyRow label="Tenant / guest paid" value={KES(split.snapshot!.payer_total_kes)} />
          <MoneyRow label="Spacer" value={KES(s.spacer_payout_kes)} />
          <MoneyRow label={`Agent reward (${split.reward?.status ?? s.reward_status})`} value={KES(s.agent_reward_kes)} tone={s.agent_reward_kes > 0 ? 'green' : undefined} />
          <MoneyRow label="E-Space gross" value={KES(s.platform_gross_kes)} />
          <MoneyRow label="Provider fee" value={`− ${KES(split.provider_cost_kes ?? s.provider_fee_kes)}`} tone="amber" />
          <MoneyRow border strong label="E-Space net" value={KES(s.platform_gross_kes - (split.provider_cost_kes ?? s.provider_fee_kes))} tone="green" />
        </>
      ) : (
        <>
          <MoneyRow label="Service fee" value={KES(split.legacy.service_fee_kes)} />
          <MoneyRow label="Host fee" value={KES(split.legacy.host_fee_kes)} />
          <MoneyRow label="Spacer (rent)" value={KES(split.legacy.host_payout_kes)} />
          <MoneyRow label="Deposit" value={KES(split.legacy.deposit_kes)} />
          <MoneyRow border strong label="E-Space revenue" value={KES(split.legacy.platform_revenue_kes)} />
        </>
      )}
    </Card>
  );
}
