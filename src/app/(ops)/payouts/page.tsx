import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { Drawer } from '@/components/ops/drawer';
import { PayoutTable } from '@/components/ops/payout-table';
import { Card, MoneyRow, SafetyCheck, Tabs, btn } from '@/components/ops/ui';
import { actorOf, opsFor, requireOps, stepUp } from '@/lib/ops/auth';
import { audit, opsPayoutDetail, opsPayoutQueue } from '@/lib/ops/data';
import { kes, roleLabel } from '@/lib/ops/format';
import { payoutMode } from '@/lib/ops/payouts';
import { rpc, sb } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

const TABS = [
  ['action', 'Needs action'],
  ['processing', 'Processing'],
  ['paid', 'Paid'],
  ['failed', 'Failed'],
] as const;

type Detail = {
  withdrawal?: Record<string, unknown>;
  payout_request?: Record<string, unknown>;
  items?: { booking_id: string; amount_kes: number; listing: string; move_in: string | null; rent: number | null; deposit: number | null }[];
  available_kes: number;
  spacer: { id: string; name: string | null; kind: string | null; id_status: string | null; id_verified_at: string | null; payout_name: string | null };
  checks: { first_payout: boolean; number_age_days: number | null; name_matches: boolean; open_issues: number; id_verified: boolean };
};

/** Payouts (redesign §3.7). */
export default async function PayoutsPage({ searchParams }: { searchParams: Promise<{ tab?: string; open?: string; q?: string; done?: string; error?: string }> }) {
  const ops = await requireOps('/payouts', ['finance']);
  const params = await searchParams;
  const tab = TABS.some(([k]) => k === params.tab) ? params.tab! : 'action';
  const queue = await opsPayoutQueue(tab);
  const q = (params.q ?? '').trim().toLowerCase();
  const rows = (queue.data?.rows ?? []).filter((r) => !q || [r.spacer.name, r.send_to, r.id].some((v) => (v ?? '').toLowerCase().includes(q)));
  const open = params.open ? rows.find((r) => r.key === params.open) ?? null : null;
  const detail = open ? ((await opsPayoutDetail(open.source, open.id)).data as Detail | null) : null;
  const mode = payoutMode();

  async function recordManual(formData: FormData) {
    'use server';
    const ops = await opsFor(['finance']);
    const id = String(formData.get('id') ?? '');
    const code = String(formData.get('mpesa') ?? '').trim();
    const reason = String(formData.get('reason') ?? '').trim();
    const totp = String(formData.get('totp') ?? '').replace(/\D/g, '');
    const back = `/payouts?tab=${tab}&open=${encodeURIComponent(`p:${id}`)}`;
    if (code.length < 6 || !reason) redirect(`${back}&error=${encodeURIComponent('Manual recording needs the M-Pesa code and a reason.')}`);
    const step = await stepUp(ops, totp || undefined);
    if (!step.ok) redirect(`${back}&error=${encodeURIComponent(step.error ?? 'Confirm with your authenticator code.')}`);
    const res = await sb('payout_requests', {
      query: `id=eq.${encodeURIComponent(id)}&status=in.(pending,processing)`,
      method: 'PATCH',
      body: { status: 'paid', processed_at: new Date().toISOString(), reference_note: `Manual M-Pesa ${code} · ${reason}`.slice(0, 300) },
    });
    if (res.error) redirect(`${back}&error=${encodeURIComponent(res.error)}`);
    await audit(actorOf(ops), 'payout_recorded_manually', { payout_request: id, mpesa_code: code, reason });
    revalidatePath('/payouts');
    redirect(`/payouts?tab=${tab}&done=recorded`);
  }

  async function nudge(formData: FormData) {
    'use server';
    const ops = await opsFor(['finance']);
    const profile = String(formData.get('profile') ?? '');
    const id = String(formData.get('id') ?? '');
    await rpc('notify_profile', { p_profile: profile, p_title: 'Your withdrawal didn’t go through', p_body: 'The money is back in your E-Space wallet. Check your payout number, then withdraw again.', p_route: '/wallet', p_meta: { withdrawal: id } });
    await audit(actorOf(ops), 'payout_retry_requested', { withdrawal: id, profile });
    redirect(`/payouts?tab=${tab}&done=nudged`);
  }

  const counts = queue.data?.counts;
  const closeHref = `/payouts?tab=${tab}${q ? `&q=${encodeURIComponent(q)}` : ''}`;
  const blocked = detail ? !detail.checks.id_verified : false;
  const amount = Number((detail?.withdrawal ?? detail?.payout_request)?.amount_kes ?? 0);
  const reward = (detail?.items ?? []).reduce((s, i) => s + Math.max(0, i.amount_kes - (Number(i.rent ?? 0) + Number(i.deposit ?? 0))), 0);

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 md:px-7">
        <div className="flex flex-wrap items-center gap-3.5">
          <h1 className="m-0 text-[16px] font-semibold">Payouts</h1>
          <Tabs label="Status" items={TABS.map(([k, l]) => ({ href: `/payouts?tab=${k}`, label: l, count: counts?.[k as keyof typeof counts] ?? 0, active: tab === k, tone: k === 'failed' && tab !== k ? ('red' as const) : undefined }))} />
        </div>
        <form action="/payouts" className="flex">
          <input type="hidden" name="tab" value={tab} />
          <label className="flex">
            <span className="sr-only">Search payouts</span>
            <input name="q" defaultValue={params.q ?? ''} placeholder="Name, phone or M-Pesa code" className={btn.input + ' w-[220px]'} />
          </label>
        </form>
      </header>
      {params.done ? <p className="mx-6 mt-4 mb-0 rounded-[8px] bg-green-soft px-3 py-2 text-green-light">Done. Written to the audit log.</p> : null}
      {params.error ? <p role="alert" className="mx-6 mt-4 mb-0 rounded-[8px] bg-red-soft px-3 py-2 text-red">{params.error}</p> : null}

      <PayoutTable rows={rows} tab={tab} mode={mode} error={queue.error} />

      {open && detail ? (
        <Drawer title="Payout details" closeHref={closeHref} width={420}>
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-border font-semibold">{(detail.spacer.name ?? '··').split(' ').map((p) => p[0]).slice(0, 2).join('')}</div>
            <div className="flex flex-col">
              <span className="text-[15px] font-semibold">{detail.spacer.name ?? 'Spacer'}</span>
              <span className="text-muted">
                {roleLabel(detail.spacer.kind)} · {detail.checks.id_verified ? `ID checked${detail.spacer.id_verified_at ? ` ${new Date(detail.spacer.id_verified_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : ''}` : 'ID not verified'}
              </span>
            </div>
          </div>
          <Card className="num flex flex-col gap-2 p-3.5">
            {(detail.items ?? []).map((i) => (
              <MoneyRow key={i.booking_id} label={`Rent + deposit${i.move_in ? ` (move-in ${new Date(i.move_in).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })})` : ''} · ${i.listing}`} value={(Number(i.rent ?? 0) + Number(i.deposit ?? 0) || i.amount_kes).toLocaleString('en-KE')} />
            ))}
            {reward > 0 ? <MoneyRow label="Placement reward" value={reward.toLocaleString('en-KE')} /> : null}
            <MoneyRow border strong label="Requested" value={kes(amount)} />
            <MoneyRow label="Ledger available" value={`${detail.available_kes.toLocaleString('en-KE')} ${detail.available_kes >= amount || open.status !== 'pending' ? '✓' : '✗'}`} tone={detail.available_kes >= amount || open.status !== 'pending' ? 'green' : 'red'} />
          </Card>
          <div className="flex flex-col gap-2">
            <span className="font-semibold">Risk checks</span>
            <SafetyCheck label="ID verified" ok={detail.checks.id_verified} />
            <SafetyCheck label="First payout" ok={!detail.checks.first_payout} warn value={detail.checks.first_payout ? undefined : 'No'} />
            <SafetyCheck label="Payout number age" ok={(detail.checks.number_age_days ?? 0) >= 1} warn value={detail.checks.number_age_days === null ? 'unknown' : `${detail.checks.number_age_days} days`} />
            <SafetyCheck label="Name matches M-Pesa" ok={detail.checks.name_matches} warn />
            <SafetyCheck label="Open issues or refunds" ok={detail.checks.open_issues === 0} value={detail.checks.open_issues === 0 ? 'None' : String(detail.checks.open_issues)} />
          </div>
          {blocked ? <p className="m-0 rounded-[8px] bg-red-soft px-3 py-2 text-red">Unverified Spacers can’t be paid until their ID is approved.</p> : null}
          {open.source === 'withdrawal' && open.status === 'failed' ? (
            <form action={nudge} className="flex flex-col gap-2">
              <input type="hidden" name="profile" value={detail.spacer.id} />
              <input type="hidden" name="id" value={open.id} />
              <p className="m-0 rounded-[8px] bg-red-soft px-3 py-2 text-red">eConfirm: {open.failure_reason ?? 'not paid'}. The money went back to their wallet.</p>
              <button type="submit" className={btn.primary}>
                Retry: ask the Spacer to withdraw again
              </button>
            </form>
          ) : null}
          {open.source === 'payout_request' && open.status === 'pending' && !blocked ? (
            <form action={recordManual} className="flex flex-col gap-2 rounded-[12px] border border-border p-3">
              <input type="hidden" name="id" value={open.id} />
              <span className="font-semibold">Record a manual M-Pesa payout (fallback)</span>
              <input name="mpesa" required placeholder="M-Pesa code, e.g. SKL3XXXXXX" className={btn.input} />
              <input name="reason" required placeholder="Reason (required)" className={btn.input} />
              {ops.lastTotpAt && Date.now() - ops.lastTotpAt < 600000 ? null : <input name="totp" inputMode="numeric" maxLength={6} placeholder="Authenticator code" className={btn.input + ' num'} />}
              <button type="submit" className={btn.secondary}>
                Record payout of {kes(amount)}
              </button>
            </form>
          ) : null}
        </Drawer>
      ) : null}
    </>
  );
}
