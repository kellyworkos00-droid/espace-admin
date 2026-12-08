import { revalidatePath } from 'next/cache';
import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';

import { Shell } from '@/components/shell';
import { Badge, LoadError, Metric, Notice, PageHead, SectionTitle, Table, Empty, kes, when } from '@/components/ui';
import { adminActor, codeMatches, requireAdmin } from '@/lib/auth';
import { hasServiceRole, sb } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

/**
 * Fee rules: what E-Space charges, by listing type, over time.
 *
 * The app and the server both read public.fee_rules; every booking keeps a
 * snapshot of the rule it was made under, so nothing here can change the
 * money on an existing booking. The database enforces that too: rules never
 * overlap, a rule that has applied to a booking can never be edited or
 * deleted, and it can only be ended at a future time.
 *
 * Scheduling a change: at least 30 days ahead (Spacers are told in the app),
 * unless it is an emergency, which needs a written reason. Every change
 * needs a fresh authenticator code and is written to admin_audit_log.
 */

type Rule = {
  id: number;
  listing_type: 'short_stay' | 'rental' | 'commercial';
  host_fee_bps: number;
  guest_fee_bps: number;
  valid_from: string;
  valid_to: string | null;
  label: string | null;
  notes: string | null;
  created_by: string;
  created_at: string;
};
type Audit = { id: number; created_at: string; actor: string; action: string; detail: Record<string, unknown> | null };

const TYPES: { key: Rule['listing_type']; label: string }[] = [
  { key: 'short_stay', label: 'BnB / short stay' },
  { key: 'rental', label: 'Rental' },
  { key: 'commercial', label: 'Commercial' },
];
const typeLabel = (key: string) => TYPES.find((type) => type.key === key)?.label ?? key;
const pct = (bps: number) => `${Number.isInteger(bps / 100) ? bps / 100 : (bps / 100).toFixed(2)}%`;
/** Half-up to the shilling, as compute_fees() does. */
const bpsOf = (base: number, bps: number) => Math.floor((Math.max(0, Math.round(base)) * bps + 5000) / 10000);
/** "31 Dec 2027": the last day a rule applies, in Kenya time (valid_to is exclusive). */
function lastDay(validTo: string | null) {
  if (!validTo) return 'no end';
  const end = new Date(Date.parse(validTo) - 1000);
  return end.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Nairobi' });
}
function firstDay(validFrom: string) {
  return new Date(validFrom).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Nairobi' });
}

const ERRORS: Record<string, string> = {
  password: 'That authenticator code is wrong or expired. Nothing was changed.',
  needs_30_days: 'A change must start at least 30 days from today, so Spacers can be told. Tick "Emergency" only if it truly cannot wait.',
  needs_reason: 'An emergency change needs a reason of at least 10 characters.',
  must_start_in_future: 'A rule can only start in the future.',
  same_start: 'A rule already starts on that day. Cancel that scheduled rule first, then schedule the new one.',
  bad_input: 'Check the fees: each must be between 0% and 50%, and a start date is needed.',
  already_started: 'That rule has already started, so it can no longer be cancelled.',
  end_before_start: 'The end date must be after the start date.',
  overlaps_next: 'That end date runs into the next scheduled rule. End it on or before that rule starts.',
  failed: 'The database refused the change. Nothing was changed.',
};

export default async function FeeRulesPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; done?: string; price?: string; type?: string }>;
}) {
  await requireAdmin();
  const params = await searchParams;

  const [rulesResult, usedBookings, usedCheckouts, audit] = await Promise.all([
    sb<Rule>('fee_rules', { query: 'select=*&order=listing_type.asc,valid_from.asc' }),
    sb<{ fee_rule_id: number }>('bookings', { query: 'select=fee_rule_id&fee_rule_id=not.is.null&limit=10000' }),
    sb<{ fee_rule_id: number }>('checkouts', { query: 'select=fee_rule_id&fee_rule_id=not.is.null&limit=10000' }),
    sb<Audit>('admin_audit_log', { query: 'select=*&action=like.fee_rule*&order=created_at.desc&limit=50' }),
  ]);
  const rules = rulesResult.rows;
  const uses = new Map<number, number>();
  for (const row of [...usedBookings.rows, ...usedCheckouts.rows]) uses.set(row.fee_rule_id, (uses.get(row.fee_rule_id) ?? 0) + 1);

  const now = Date.now();
  const inForce = (rule: Rule) => Date.parse(rule.valid_from) <= now && (rule.valid_to == null || now < Date.parse(rule.valid_to));
  const current = rules.filter(inForce);
  const scheduled = rules.filter((rule) => Date.parse(rule.valid_from) > now);
  const history = rules.filter((rule) => rule.valid_to != null && Date.parse(rule.valid_to) <= now);

  async function schedule(formData: FormData) {
    'use server';
    await requireAdmin();
    if (!(await codeMatches(String(formData.get('password') ?? '')))) redirect('/fee-rules?error=password');
    const type = String(formData.get('type') ?? '');
    const host = Math.round(Number(formData.get('host') ?? NaN) * 100);
    const guest = Math.round(Number(formData.get('guest') ?? NaN) * 100);
    const day = String(formData.get('starts') ?? '');
    const until = String(formData.get('ends') ?? '');
    if (!TYPES.some((t) => t.key === type) || !(host >= 0 && host <= 5000) || !(guest >= 0 && guest <= 5000) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      redirect('/fee-rules?error=bad_input');
    }
    const result = await sb('rpc/schedule_fee_rule', {
      method: 'POST',
      body: {
        p_type: type,
        p_host_bps: host,
        p_guest_bps: guest,
        p_from: `${day}T00:00:00+03:00`, // midnight in Kenya
        p_label: String(formData.get('label') ?? ''),
        p_notes: String(formData.get('notes') ?? ''),
        p_actor: await adminActor(),
        p_emergency: formData.get('emergency') === 'on',
        p_reason: String(formData.get('reason') ?? '') || null,
        // Optional: the last day is inclusive, so the rule ends at the next midnight in Kenya.
        p_to: /^\d{4}-\d{2}-\d{2}$/.test(until) ? new Date(Date.parse(`${until}T00:00:00+03:00`) + 86_400_000).toISOString() : null,
      },
    });
    if (result.error) {
      const code = Object.keys(ERRORS).find((key) => result.error?.includes(key)) ?? 'failed';
      redirect(`/fee-rules?error=${code}`);
    }
    revalidatePath('/fee-rules');
    redirect('/fee-rules?done=scheduled');
  }

  async function cancel(formData: FormData) {
    'use server';
    await requireAdmin();
    if (!(await codeMatches(String(formData.get('password') ?? '')))) redirect('/fee-rules?error=password');
    const result = await sb('rpc/cancel_fee_rule', {
      method: 'POST',
      body: { p_id: Number(formData.get('id')), p_actor: await adminActor(), p_reason: String(formData.get('reason') ?? '') || null },
    });
    if (result.error) redirect(`/fee-rules?error=${result.error.includes('already_started') ? 'already_started' : 'failed'}`);
    revalidatePath('/fee-rules');
    redirect('/fee-rules?done=cancelled');
  }

  // Preview: what a price means under the rule in force and the next one.
  const previewType = (TYPES.find((t) => t.key === params.type)?.key ?? 'short_stay') as Rule['listing_type'];
  const previewPrice = Math.max(0, Math.floor(Number(params.price ?? 13000)) || 0);
  const previewRules = [
    current.find((rule) => rule.listing_type === previewType),
    scheduled.find((rule) => rule.listing_type === previewType),
  ].filter(Boolean) as Rule[];

  const row = (rule: Rule, actions?: ReactNode) => (
    <tr key={rule.id}>
      <td>
        <div style={{ fontWeight: 700 }}>{typeLabel(rule.listing_type)}</div>
        <div className="mono">#{rule.id}</div>
      </td>
      <td className="num">{pct(rule.guest_fee_bps)}</td>
      <td className="num">{pct(rule.host_fee_bps)}</td>
      <td className="nowrap">
        {firstDay(rule.valid_from)} → {lastDay(rule.valid_to)}
      </td>
      <td>
        {rule.label ? <Badge value={rule.label} tone={rule.host_fee_bps === 0 ? 'green' : 'grey'} /> : null}
        {rule.notes ? <div className="dim">{rule.notes}</div> : null}
      </td>
      <td className="num">{uses.get(rule.id) ?? 0}</td>
      <td>{actions ?? (uses.get(rule.id) ? <span className="dim">Locked (used)</span> : null)}</td>
    </tr>
  );
  const head = ['Type', 'Guest service fee', 'Host fee', 'Applies', 'Label', 'Bookings', ''];

  return (
    <Shell>
      <PageHead title="Fee rules" description="What E-Space charges, by listing type. Every booking keeps the rule it was made under." />
      <LoadError error={rulesResult.error} what="fee rules" keyed={hasServiceRole} />
      {params.error ? (
        <Notice tone="error" title="Not changed">
          {ERRORS[params.error] ?? ERRORS.failed}
        </Notice>
      ) : null}
      {params.done ? (
        <Notice tone="info" title={params.done === 'cancelled' ? 'Scheduled rule cancelled' : 'Rule scheduled'}>
          Written to the audit log. Spacers with an affected listing are told in the app 60, 30 and 7 days before a 0% offer ends.
        </Notice>
      ) : null}

      <div className="grid cols-3" style={{ marginBottom: 16 }}>
        {TYPES.map((type) => {
          const rule = current.find((r) => r.listing_type === type.key);
          return (
            <Metric
              key={type.key}
              label={type.label}
              value={rule ? `${pct(rule.host_fee_bps)} host · ${pct(rule.guest_fee_bps)} guest` : 'No rule'}
              tone={rule ? undefined : 'bad'}
              hint={rule ? `${rule.label ?? 'Rule'} until ${lastDay(rule.valid_to)}` : 'Bookings fall back to 10% / 5%'}
            />
          );
        })}
      </div>

      <Notice tone="warn" title="Commercial = Rental, pending CEO confirmation">
        Commercial spaces are charged exactly as rentals (0% host fee until 31 Dec 2027, then the same placeholder). Confirm or change it
        by scheduling a commercial rule below.
      </Notice>

      <SectionTitle count={current.length}>In force now</SectionTitle>
      <Table head={head}>{current.length ? current.map((rule) => row(rule)) : <Empty>No rule is in force.</Empty>}</Table>

      <SectionTitle count={scheduled.length}>Scheduled</SectionTitle>
      <Table head={head}>
        {scheduled.length ? (
          scheduled.map((rule) =>
            row(
              rule,
              <form action={cancel} style={{ display: 'grid', gap: 4, minWidth: 180 }}>
                <input type="hidden" name="id" value={rule.id} />
                <input name="reason" placeholder="Why cancel?" />
                <input name="password" inputMode="numeric" maxLength={6} placeholder="Authenticator code" required autoComplete="one-time-code" />
                <button className="btn small" type="submit">
                  Cancel rule
                </button>
              </form>
            )
          )
        ) : (
          <Empty>Nothing scheduled.</Empty>
        )}
      </Table>

      <SectionTitle>Schedule a change</SectionTitle>
      <form action={schedule} className="card" style={{ display: 'grid', gap: 10, maxWidth: 560, padding: 16, marginBottom: 24 }}>
        <label>
          Listing type{' '}
          <select name="type" defaultValue="rental">
            {TYPES.map((type) => (
              <option key={type.key} value={type.key}>
                {type.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Host fee (%) <input name="host" type="number" step="0.01" min={0} max={50} required defaultValue={10} />
        </label>
        <label>
          Guest service fee (%) <input name="guest" type="number" step="0.01" min={0} max={50} required defaultValue={5} />
        </label>
        <label>
          Starts (00:00 Kenya time) <input name="starts" type="date" required />
        </label>
        <label>
          Last day (optional) <input name="ends" type="date" />
        </label>
        <div className="dim">With a last day, the rule in force today carries on the day after, so there is never a gap.</div>
        <label>
          Label <input name="label" placeholder="e.g. Standard" />
        </label>
        <label>
          Notes <input name="notes" placeholder="Why this change" />
        </label>
        <label>
          <input type="checkbox" name="emergency" /> Emergency: starts in under 30 days
        </label>
        <label>
          Emergency reason <input name="reason" placeholder="Required for an emergency change" />
        </label>
        <label>
          Authenticator code <input name="password" inputMode="numeric" maxLength={6} required autoComplete="one-time-code" />
        </label>
        <div className="dim">
          The rule in force is ended the moment this one starts; existing bookings keep their fees. A rule that has applied to a booking
          can never be edited.
        </div>
        <button className="btn primary" type="submit">
          Schedule rule
        </button>
      </form>

      <SectionTitle>Preview</SectionTitle>
      <form method="get" style={{ display: 'flex', gap: 8, alignItems: 'end', marginBottom: 12, flexWrap: 'wrap' }}>
        <label>
          Type{' '}
          <select name="type" defaultValue={previewType}>
            {TYPES.map((type) => (
              <option key={type.key} value={type.key}>
                {type.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          {previewType === 'short_stay' ? 'Stay price (after discounts)' : "First month's rent"}{' '}
          <input name="price" type="number" min={0} defaultValue={previewPrice} />
        </label>
        <button className="btn small" type="submit">
          Show
        </button>
      </form>
      <Table head={['Rule', 'Guest pays', 'Service fee', 'Host fee', 'Spacer receives', 'E-Space earns']}>
        {previewRules.length ? (
          previewRules.map((rule) => {
            const service = bpsOf(previewPrice, rule.guest_fee_bps);
            const hostFee = bpsOf(previewPrice, rule.host_fee_bps);
            return (
              <tr key={rule.id}>
                <td>
                  {rule.label ?? `#${rule.id}`} <span className="dim">from {firstDay(rule.valid_from)}</span>
                </td>
                <td className="num">{kes(previewPrice + service)}</td>
                <td className="num">{kes(service)}</td>
                <td className="num">{kes(hostFee)}</td>
                <td className="num">{kes(previewPrice - hostFee)}</td>
                <td className="num">{kes(service + hostFee)}</td>
              </tr>
            );
          })
        ) : (
          <Empty>No rule for this type.</Empty>
        )}
      </Table>
      <div className="dim" style={{ marginTop: 6 }}>
        Deposits are never part of the fee base: a rental tenant also pays the deposit on top, untouched by fees.
      </div>

      <SectionTitle count={history.length}>History</SectionTitle>
      <Table head={head}>{history.length ? history.map((rule) => row(rule)) : <Empty>No rule has ended yet.</Empty>}</Table>

      <SectionTitle>Audit log</SectionTitle>
      <Table head={['When', 'Who', 'What', 'Detail']}>
        {audit.rows.length ? (
          audit.rows.map((entry) => (
            <tr key={entry.id}>
              <td className="nowrap">{when(entry.created_at)}</td>
              <td>{entry.actor}</td>
              <td>{entry.action.replace(/_/g, ' ')}</td>
              <td className="mono" style={{ maxWidth: 420, whiteSpace: 'normal' }}>
                {JSON.stringify(entry.detail)}
              </td>
            </tr>
          ))
        ) : (
          <Empty>No fee rule changes yet.</Empty>
        )}
      </Table>
    </Shell>
  );
}
