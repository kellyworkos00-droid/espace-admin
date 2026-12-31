import { revalidatePath } from 'next/cache';
import Link from 'next/link';
import { redirect } from 'next/navigation';

import { PageHeader } from '@/components/ops/frame';
import { PushToggle } from '@/components/ops/push-toggle';
import { Card, CardTitle, Pill, Tabs, btn } from '@/components/ops/ui';
import { actorOf, inviteAdmin, opsFor, requireOps, stepUp } from '@/lib/ops/auth';
import { audit, opsFeeRulesV2, type FeeRuleV2 } from '@/lib/ops/data';
import { vapidPublicKey } from '@/lib/ops/push';
import { age, clock } from '@/lib/ops/format';
import type { OpsRole } from '@/lib/ops/session';
import { readReviewTime } from '@/lib/ops/verification-status';
import { rpc, sb } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

const TABS = [
  ['team', 'Team & roles'],
  ['payouts', 'Payout accounts'],
  ['money', 'Payout settings'],
  ['fees', 'Fees'],
  ['flags', 'Flags'],
  ['legal', 'Legal'],
] as const;

const ROLES: [OpsRole, string][] = [
  ['owner', 'Owner: everything, including withdrawals'],
  ['finance', 'Finance: money, payouts, refunds, bookings'],
  ['verifier', 'Verifier: IDs and listings'],
  ['support', 'Support: inbox, people, bookings'],
];

/** Where a settings action returns to (the tab travels in a hidden field). */
function backTo(formData: FormData, msg?: string, err?: string) {
  const tab = String(formData.get('tab') ?? 'team');
  return `/settings?tab=${encodeURIComponent(tab)}${msg ? `&done=${encodeURIComponent(msg)}` : ''}${err ? `&error=${encodeURIComponent(err)}` : ''}`;
}

/** Owner only, with a fresh authenticator code. */
async function guard(formData: FormData) {
  const o = await opsFor(['owner']);
  const step = await stepUp(o, String(formData.get('code') ?? '').replace(/\D/g, '') || undefined);
  if (!step.ok) redirect(backTo(formData, undefined, step.error));
  return o;
}

/** Settings (panel spec §4.11). Owner-only changes need a fresh authenticator code. */
export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string; done?: string; error?: string }> }) {
  const ops = await requireOps('/settings', ['owner']);
  const params = await searchParams;
  const tab = TABS.some(([k]) => k === params.tab) ? params.tab! : 'team';
  const [team, accounts, payoutSettings, config, legal] = await Promise.all([
    sb<{ user_id: string; email: string; full_name: string | null; role: OpsRole; created_at: string; disabled_at: string | null }>('admin_users', { query: 'select=user_id,email,full_name,role,created_at,disabled_at&order=created_at' }),
    sb<{ id: string; kind: string; label: string; masked: string; holder_name: string | null; created_at: string; verified_at: string | null; disabled_at: string | null }>('ops_payout_accounts', { query: 'select=id,kind,label,masked,holder_name,created_at,verified_at,disabled_at&order=created_at' }),
    sb<{ category: string; release_hold_minutes: number; refund_window_minutes: number; rebook_credit_days: number }>('payout_settings', { query: 'select=category,release_hold_minutes,refund_window_minutes,rebook_credit_days&order=category' }),
    sb<{ key: string; value: unknown }>('app_config', { query: 'select=key,value&order=key' }),
    sb<{ doc_key: string; version: string; title: string; published_at: string }>('legal_documents', { query: 'select=doc_key,version,title,published_at&order=published_at.desc' }),
  ]);
  const fresh = ops.lastTotpAt !== null && Date.now() - ops.lastTotpAt < 600_000;
  const feeRules = tab === 'fees' ? await opsFeeRulesV2() : null;

  async function addMember(formData: FormData) {
    'use server';
    const o = await guard(formData);
    const role = String(formData.get('role')) as OpsRole;
    if (!ROLES.some(([r]) => r === role)) redirect(backTo(formData, undefined, 'Pick a role.'));
    const r = await inviteAdmin(String(formData.get('email') ?? ''), String(formData.get('name') ?? ''), role, actorOf(o));
    if (!r.ok) redirect(backTo(formData, undefined, r.error));
    await audit(actorOf(o), 'admin_invited', { email: String(formData.get('email')), role });
    revalidatePath('/settings');
    redirect(backTo(formData, 'Invite sent. They set a password from the email, then add an authenticator.'));
  }

  async function updateMember(formData: FormData) {
    'use server';
    const o = await guard(formData);
    const id = String(formData.get('id') ?? '');
    const role = String(formData.get('role') ?? '');
    const disable = formData.get('disable') === '1';
    if (id === o.userId && (disable || role !== 'owner')) redirect(backTo(formData, undefined, 'You can’t remove your own owner access.'));
    await sb('admin_users', { query: `user_id=eq.${encodeURIComponent(id)}`, method: 'PATCH', body: disable ? { disabled_at: new Date().toISOString() } : { role, disabled_at: null } });
    await audit(actorOf(o), disable ? 'admin_disabled' : 'admin_role_changed', { user: id, role });
    revalidatePath('/settings');
    redirect(backTo(formData, 'Saved.'));
  }

  async function addAccount(formData: FormData) {
    'use server';
    const o = await guard(formData);
    const kind = String(formData.get('kind')) === 'bank' ? 'bank' : 'mpesa';
    const destination = String(formData.get('destination') ?? '').replace(/\s/g, '');
    const label = String(formData.get('label') ?? '').trim() || (kind === 'mpesa' ? 'M-Pesa' : 'Bank account');
    if (destination.length < 6) redirect(backTo(formData, undefined, 'Enter the full number or account.'));
    const masked = kind === 'mpesa' ? `${destination.replace(/^\+?254/, '0').slice(0, 4)} ••• ${destination.slice(-3)}` : `••• ${destination.slice(-4)}`;
    const res = await sb('ops_payout_accounts', {
      method: 'POST',
      body: { kind, label, destination, masked, holder_name: String(formData.get('holder') ?? '') || null, verified_at: new Date().toISOString(), created_by: actorOf(o) },
    });
    if (res.error) redirect(backTo(formData, undefined, res.error));
    await audit(actorOf(o), 'payout_account_added', { kind, label, masked });
    revalidatePath('/settings');
    redirect(backTo(formData, 'Added. It can be used for withdrawals 24 hours from now.'));
  }

  async function disableAccount(formData: FormData) {
    'use server';
    const o = await guard(formData);
    const id = String(formData.get('id') ?? '');
    await sb('ops_payout_accounts', { query: `id=eq.${encodeURIComponent(id)}`, method: 'PATCH', body: { disabled_at: new Date().toISOString() } });
    await audit(actorOf(o), 'payout_account_disabled', { account: id });
    revalidatePath('/settings');
    redirect(backTo(formData, 'Removed.'));
  }

  async function savePayoutSettings(formData: FormData) {
    'use server';
    const o = await guard(formData);
    const reason = String(formData.get('reason') ?? '').trim();
    if (!reason) redirect(backTo(formData, undefined, 'Every change needs a reason.'));
    const category = String(formData.get('category'));
    const hold = Number(formData.get('hold'));
    if (category === 'bnb' && (hold < 60 || hold > 120)) redirect(backTo(formData, undefined, 'The BnB clearing hold must be 60 to 120 minutes.'));
    const r = await rpc('admin_set_payout_settings', { p_category: category, p_hold: hold, p_window: Number(formData.get('window')), p_days: Number(formData.get('days')), p_actor: actorOf(o), p_reason: reason });
    if (r.error) redirect(backTo(formData, undefined, r.error));
    revalidatePath('/settings');
    redirect(backTo(formData, 'Saved and written to the audit log.'));
  }

  /** Fees: never edited in place. A change is a NEW rule that starts in the future (owner, code, reason, audit). */
  /** The ID review time the app promises ("Usually within {time}"). One value: app_config.idv_review_time. */
  async function saveReviewTime(formData: FormData) {
    'use server';
    const o = await guard(formData);
    const read = readReviewTime(String(formData.get('review_time') ?? ''));
    if (!read.ok) redirect(backTo(formData, undefined, read.error));
    const r = await sb('app_config', { query: 'on_conflict=key', method: 'POST', body: { key: 'idv_review_time', value: read.value } });
    if (r.error) redirect(backTo(formData, undefined, r.error));
    await audit(actorOf(o), 'idv_review_time_set', { value: read.value });
    revalidatePath('/settings');
    redirect(backTo(formData, `The app now says "Usually within ${read.value}".`));
  }

  async function scheduleFeeRule(formData: FormData) {
    'use server';
    const o = await guard(formData);
    const reason = String(formData.get('reason') ?? '').trim();
    if (reason.length < 5) redirect(backTo(formData, undefined, 'Every fee change needs a reason.'));
    const from = new Date(String(formData.get('from') ?? '') + ':00+03:00');
    if (!(from.getTime() > Date.now())) redirect(backTo(formData, undefined, 'A new rule must start in the future.'));
    const pct = (name: string) => Math.round(Number(formData.get(name) ?? 0) * 100);
    const cap = String(formData.get('cap') ?? '').trim();
    const r = await rpc<number>('ops_schedule_fee_rule_v2', {
      p_category: String(formData.get('category')),
      p_spacer_kind: String(formData.get('kind')),
      p_payer_fee_bps: pct('payer'),
      p_payer_fee_cap_kes: cap ? Math.round(Number(cap)) : null,
      p_host_fee_bps: pct('host'),
      p_reward_share_bps: pct('reward'),
      p_provider_fee_bps: pct('provider'),
      p_provider_fee_bearer: String(formData.get('bearer') ?? 'platform'),
      p_from: from.toISOString(),
      p_actor: actorOf(o),
      p_reason: reason,
    });
    if (r.error) redirect(backTo(formData, undefined, r.error));
    revalidatePath('/settings');
    redirect(backTo(formData, `Rule #${r.data} scheduled and written to the audit log. Bookings before it keep their fees.`));
  }

  const codeInput = (
    <>
      <input type="hidden" name="tab" value={tab} />
      {fresh ? null : <input name="code" inputMode="numeric" maxLength={6} required placeholder="2FA code" className={btn.input + ' num w-[110px]'} aria-label="Authenticator code" />}
    </>
  );

  return (
    <>
      <PageHeader crumb="Insights" title="Settings">
        <Link href="/fee-rules" className={btn.secondary + ' py-[7px]'}>
          Fee rules
        </Link>
      </PageHeader>
      <div className="flex w-full max-w-[1100px] flex-col gap-4 px-4 py-5 md:px-7">
        <Tabs label="Settings" items={TABS.map(([k, l]) => ({ href: `/settings?tab=${k}`, label: l, active: tab === k }))} />
        {params.done ? <p className="m-0 rounded-[8px] bg-green-soft px-3 py-2 text-green-light">{params.done}</p> : null}
        {params.error ? <p role="alert" className="m-0 rounded-[8px] bg-red-soft px-3 py-2 text-red">{params.error}</p> : null}

        {tab === 'fees' ? <FeesTab rules={feeRules?.data ?? []} error={feeRules?.error ?? null} action={scheduleFeeRule} codeInput={codeInput} /> : null}

        {tab === 'team' ? (
          <>
            <Card className="flex flex-col gap-2 p-4">
              <CardTitle>Team</CardTitle>
              {team.rows.map((m) => (
                <form key={m.user_id} action={updateMember} className="flex flex-wrap items-center gap-2 border-b border-raised py-2">
                  <input type="hidden" name="id" value={m.user_id} />
                  <span className="flex min-w-[220px] flex-1 flex-col">
                    <span className="font-semibold">{m.full_name ?? m.email}</span>
                    <span className="text-muted">
                      {m.email} · added {age(m.created_at)} ago {m.disabled_at ? '· disabled' : ''}
                    </span>
                  </span>
                  <select name="role" defaultValue={m.role} className={btn.input} aria-label="Role">
                    {ROLES.map(([r]) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                  {codeInput}
                  <button type="submit" className={btn.secondary}>
                    Save
                  </button>
                  {!m.disabled_at ? (
                    <button type="submit" name="disable" value="1" className={btn.danger}>
                      Disable
                    </button>
                  ) : null}
                </form>
              ))}
            </Card>
            <Card className="flex flex-col gap-2 p-4">
              <CardTitle>Invite an admin</CardTitle>
              <form action={addMember} className="flex flex-wrap items-center gap-2">
                <input name="name" placeholder="Full name" className={btn.input} />
                <input name="email" type="email" required placeholder="Email" className={btn.input} />
                <select name="role" defaultValue="verifier" className={btn.input} aria-label="Role">
                  {ROLES.map(([r, l]) => (
                    <option key={r} value={r}>
                      {l}
                    </option>
                  ))}
                </select>
                {codeInput}
                <button type="submit" className={btn.primary}>
                  Send invite
                </button>
              </form>
              <p className="m-0 text-[12px] text-faint">Every admin must add an authenticator app on first sign-in. Sessions end after 12 hours idle.</p>
            </Card>
            <Card className="flex flex-col gap-2 p-4">
              <CardTitle>Alerts on this device</CardTitle>
              <p className="m-0 text-muted">Install the console on your phone (Share → Add to Home Screen), then turn on push for new verifications, failed payouts and critical health alerts.</p>
              <PushToggle publicKey={vapidPublicKey()} />
            </Card>
          </>
        ) : null}

        {tab === 'payouts' ? (
          <>
            <Card className="flex flex-col gap-2 p-4">
              <CardTitle>Where revenue withdrawals can go</CardTitle>
              {accounts.rows.filter((a) => !a.disabled_at).length === 0 ? <span className="text-muted">No account yet.</span> : null}
              {accounts.rows
                .filter((a) => !a.disabled_at)
                .map((a) => {
                  const usable = new Date(a.created_at).getTime() + 86_400_000;
                  return (
                    <form key={a.id} action={disableAccount} className="flex flex-wrap items-center gap-2 border-b border-raised py-2">
                      <input type="hidden" name="id" value={a.id} />
                      <span className="flex flex-1 flex-col">
                        <span className="font-semibold">
                          {a.label} · {a.masked}
                        </span>
                        <span className="text-muted">{a.holder_name ?? ''}</span>
                      </span>
                      {usable > Date.now() ? <Pill tone="amber">Usable from {clock(new Date(usable).toISOString())}</Pill> : <Pill tone="green">Ready</Pill>}
                      {codeInput}
                      <button type="submit" className={btn.danger}>
                        Remove
                      </button>
                    </form>
                  );
                })}
            </Card>
            <Card className="flex flex-col gap-2 p-4">
              <CardTitle>Add an account</CardTitle>
              <form action={addAccount} className="flex flex-wrap items-center gap-2">
                <select name="kind" className={btn.input} aria-label="Kind">
                  <option value="mpesa">M-Pesa</option>
                  <option value="bank">Bank account</option>
                </select>
                <input name="label" placeholder="Label, e.g. Equity Bank" className={btn.input} />
                <input name="destination" required placeholder="Number or account" className={btn.input} />
                <input name="holder" placeholder="Name on the account" className={btn.input} />
                {codeInput}
                <button type="submit" className={btn.primary}>
                  Add
                </button>
              </form>
              <p className="m-0 text-[12px] text-faint">Only accounts in the owner’s name. A new account waits 24 hours before its first withdrawal.</p>
            </Card>
          </>
        ) : null}

        {tab === 'money' ? (
          <Card className="flex flex-col gap-3 p-4">
            <CardTitle>Payout settings</CardTitle>
            {payoutSettings.rows.map((s) => (
              <form key={s.category} action={savePayoutSettings} className="flex flex-wrap items-end gap-2 border-b border-raised pb-3">
                <input type="hidden" name="category" value={s.category} />
                <span className="w-[110px] font-semibold capitalize">{s.category === 'bnb' ? 'BnB' : s.category}</span>
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] text-muted">Clearing hold (min)</span>
                  <input name="hold" type="number" defaultValue={s.release_hold_minutes} className={btn.input + ' num w-[110px]'} />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] text-muted">Refund window (min)</span>
                  <input name="window" type="number" defaultValue={s.refund_window_minutes} className={btn.input + ' num w-[110px]'} />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[12px] text-muted">Credit days</span>
                  <input name="days" type="number" defaultValue={s.rebook_credit_days} className={btn.input + ' num w-[90px]'} />
                </label>
                <input name="reason" required placeholder="Reason" className={btn.input} />
                {codeInput}
                <button type="submit" className={btn.secondary}>
                  Save
                </button>
              </form>
            ))}
            <p className="m-0 text-[12px] text-faint">Today: BnB funds clear 2 hours after release; rentals and commercial are available immediately.</p>
          </Card>
        ) : null}

        {tab === 'flags' ? (
          <Card className="flex flex-col gap-2 p-4">
            <CardTitle>ID review time</CardTitle>
            <form action={saveReviewTime} className="flex flex-wrap items-center gap-2 border-b border-raised pb-3">
              <input type="hidden" name="tab" value="flags" />
              <span className="text-muted">The app says “Usually within</span>
              <input
                name="review_time"
                required
                maxLength={30}
                defaultValue={String((config.rows.find((c) => c.key === 'idv_review_time')?.value as string | undefined) ?? '24 hours')}
                aria-label="ID review time"
                className={btn.input + ' w-[140px]'}
              />
              <span className="text-muted">”</span>
              {codeInput}
              <button type="submit" className={btn.primary}>
                Save
              </button>
            </form>
            <CardTitle>Feature flags and kill switches (app_config)</CardTitle>
            {config.rows.map((c) => (
              <div key={c.key} className="num flex justify-between gap-3 border-b border-raised py-1.5">
                <span className="text-muted">{c.key}</span>
                <span>{JSON.stringify(c.value)}</span>
              </div>
            ))}
            <p className="m-0 text-[12px] text-faint">Read-only here. Flags change by migration with Zach’s OK (guardrails rule 5); analytics_enabled stays off in production.</p>
          </Card>
        ) : null}

        {tab === 'legal' ? (
          <Card className="flex flex-col gap-2 p-4">
            <CardTitle>Legal document versions</CardTitle>
            {legal.rows.map((d) => (
              <div key={d.doc_key + d.version} className="flex justify-between gap-3 border-b border-raised py-1.5">
                <span>{d.title}</span>
                <span className="num text-muted">
                  {d.version} · {new Date(d.published_at).toLocaleDateString('en-GB')}
                </span>
              </div>
            ))}
          </Card>
        ) : null}
      </div>
    </>
  );
}

const KIND_LABEL: Record<string, string> = { any: 'Everyone', landlord: 'Landlord', agent: 'Agent', property_manager: 'Property manager', bnb_host: 'BnB host' };
const CAT_LABEL: Record<string, string> = { short_stay: 'BnB', rental: 'Rentals', commercial: 'Commercial' };
const pctOf = (bps: number) => `${(bps / 100).toLocaleString('en-KE', { maximumFractionDigits: 2 })}%`;
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Nairobi' }) : 'open-ended');

/** Settings -> Fees: the fee_rules every new booking is priced from (compute_fees_v2). Read-only; changes are new future rows. */
function FeesTab({ rules, error, action, codeInput }: { rules: FeeRuleV2[]; error: string | null; action: (formData: FormData) => Promise<void>; codeInput: React.ReactNode }) {
  const shown = rules.filter((r) => r.state !== 'ended');
  return (
    <>
      <Card className="flex flex-col gap-3 p-4">
        <CardTitle>Fee rules in force and scheduled</CardTitle>
        <p className="m-0 text-[13px] text-muted">
          Read-only. Each booking keeps the rule it was made under. Agents and property managers who are ID-verified receive the reward share of the service fee; landlords receive none.
        </p>
        {error ? <p className="m-0 text-red">{error}</p> : null}
        <div className="overflow-x-auto">
          <table className="num w-full border-collapse text-[13px]">
            <thead>
              <tr className="text-left text-faint">
                {['#', 'Type', 'Spacer', 'Guest / tenant fee', 'Cap', 'Host fee', 'Reward share', 'Provider', 'From', 'To', 'State', 'Bookings'].map((h) => (
                  <th key={h} className="border-b border-raised px-2 py-2 font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  <td className="border-b border-raised px-2 py-2 text-muted">{r.id}</td>
                  <td className="border-b border-raised px-2 py-2">{CAT_LABEL[r.category] ?? r.category}</td>
                  <td className="border-b border-raised px-2 py-2">{KIND_LABEL[r.spacer_kind] ?? r.spacer_kind}</td>
                  <td className="border-b border-raised px-2 py-2">{pctOf(r.payer_fee_bps)} of {r.payer_fee_base === 'nights_total' ? 'nights' : "1st month's rent"}</td>
                  <td className="border-b border-raised px-2 py-2">{r.payer_fee_cap_kes ? `KES ${r.payer_fee_cap_kes.toLocaleString('en-KE')}` : '–'}</td>
                  <td className="border-b border-raised px-2 py-2">{pctOf(r.host_fee_bps)}</td>
                  <td className="border-b border-raised px-2 py-2">{r.reward_share_bps ? pctOf(r.reward_share_bps) : '–'}</td>
                  <td className="border-b border-raised px-2 py-2">{pctOf(r.provider_fee_bps)} · {r.provider_fee_bearer}</td>
                  <td className="border-b border-raised px-2 py-2">{day(r.valid_from)}</td>
                  <td className="border-b border-raised px-2 py-2">{day(r.valid_to)}</td>
                  <td className="border-b border-raised px-2 py-2"><Pill tone={r.state === 'active' ? 'green' : 'amber'}>{r.state}</Pill></td>
                  <td className="border-b border-raised px-2 py-2 text-right">{r.bookings}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="flex flex-col gap-3 p-4">
        <CardTitle>Schedule a change (owner)</CardTitle>
        <p className="m-0 text-[13px] text-muted">Creates a new rule that starts at the time you pick. The current rule ends at that moment. Nothing is edited in place.</p>
        <form action={action} className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <label className="flex flex-col gap-1 text-[12px] text-muted">Type
            <select name="category" className={btn.input} defaultValue="rental">
              <option value="rental">Rentals</option><option value="commercial">Commercial</option><option value="short_stay">BnB</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[12px] text-muted">Spacer
            <select name="kind" className={btn.input} defaultValue="agent">
              <option value="agent">Agent</option><option value="property_manager">Property manager</option><option value="landlord">Landlord</option><option value="bnb_host">BnB host</option><option value="any">Everyone</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[12px] text-muted">Guest / tenant fee %<input name="payer" type="number" step="0.01" min="0" max="50" defaultValue="10" className={btn.input} required /></label>
          <label className="flex flex-col gap-1 text-[12px] text-muted">Cap (KES, empty = none)<input name="cap" type="number" min="0" defaultValue="5000" className={btn.input} /></label>
          <label className="flex flex-col gap-1 text-[12px] text-muted">Host fee %<input name="host" type="number" step="0.01" min="0" max="50" defaultValue="0" className={btn.input} required /></label>
          <label className="flex flex-col gap-1 text-[12px] text-muted">Reward share %<input name="reward" type="number" step="0.01" min="0" max="100" defaultValue="50" className={btn.input} required /></label>
          <label className="flex flex-col gap-1 text-[12px] text-muted">Provider fee %<input name="provider" type="number" step="0.01" min="0" max="10" defaultValue="1" className={btn.input} required /></label>
          <label className="flex flex-col gap-1 text-[12px] text-muted">Provider fee paid by
            <select name="bearer" className={btn.input} defaultValue="platform"><option value="platform">E-Space</option><option value="split">Split with agent</option><option value="payer">Tenant (extra line)</option></select>
          </label>
          <label className="flex flex-col gap-1 text-[12px] text-muted">Starts (EAT)<input name="from" type="datetime-local" className={btn.input} required /></label>
          <label className="col-span-2 flex flex-col gap-1 text-[12px] text-muted">Reason<input name="reason" minLength={5} required className={btn.input} placeholder="Why this change" /></label>
          <div className="flex items-end gap-2">{codeInput}<button type="submit" className={btn.primary}>Schedule</button></div>
        </form>
      </Card>
    </>
  );
}
