import { randomUUID } from 'crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { Shell } from '@/components/shell';
import { Empty, LoadError, Metric, Notice, PageHead, SectionTitle, Table, kes, when } from '@/components/ui';
import { adminActor, passwordMatches, requireAdmin } from '@/lib/auth';
import { hasServiceRole, sb } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

/**
 * CEO withdrawal: E-Space's own revenue leaving the platform.
 *
 * This RECORDS a withdrawal the CEO has already made from E-Space's eConfirm
 * balance -- the same as "Mark paid" on Payouts. Nothing here sends money.
 * The database (platform_withdraw) takes it in one locked transaction: never
 * more than the available balance (released revenue only; money still in
 * escrow is not E-Space's yet), never host money, idempotent per form, and
 * written to the audit log. The admin password is asked again every time.
 */

type Withdrawal = {
  id: string;
  amount_kes: number;
  method: string;
  destination: string;
  provider_reference: string;
  note: string | null;
  actor: string;
  balance_before: number;
  created_at: string;
};

const ERRORS: Record<string, string> = {
  password: 'That password is not right. Nothing was recorded.',
  over_available: 'That is more than the available balance. Nothing was recorded.',
  bad_amount: 'Enter an amount above zero.',
  needs_destination: 'Say where it went: the bank account or M-Pesa number (last digits are enough).',
  needs_reference: 'Enter the bank or M-Pesa reference of the transfer you made.',
  confirm: 'Tick the box to confirm you have already sent this money.',
  failed: 'The database refused it. Nothing was recorded.',
};

export default async function WithdrawalsPage({ searchParams }: { searchParams: Promise<{ error?: string; done?: string }> }) {
  await requireAdmin();
  const params = await searchParams;

  const [available, held, history] = await Promise.all([
    sb<number>('rpc/platform_available_kes', { method: 'POST', body: {} }),
    sb<{ platform_revenue_amount: number | null }>('bookings', { query: 'select=platform_revenue_amount&payment_status=eq.held&fee_rule_id=not.is.null&limit=10000' }),
    sb<Withdrawal>('platform_withdrawals', { query: 'select=*&order=created_at.desc&limit=200' }),
  ]);
  const availableKes = Number((available.rows as unknown as number) ?? 0);
  const heldKes = held.rows.reduce((total, row) => total + Number(row.platform_revenue_amount ?? 0), 0);
  const withdrawnKes = history.rows.reduce((total, row) => total + Number(row.amount_kes), 0);

  async function withdraw(formData: FormData) {
    'use server';
    await requireAdmin();
    if (!passwordMatches(String(formData.get('password') ?? ''))) redirect('/withdrawals?error=password');
    if (formData.get('confirm') !== 'on') redirect('/withdrawals?error=confirm');
    const result = await sb('rpc/platform_withdraw', {
      method: 'POST',
      body: {
        p_key: String(formData.get('key') ?? ''),
        p_amount: Math.floor(Number(formData.get('amount') ?? 0)),
        p_method: formData.get('method') === 'mpesa' ? 'mpesa' : 'bank',
        p_destination: String(formData.get('destination') ?? '').slice(0, 80),
        p_reference: String(formData.get('reference') ?? '').slice(0, 80),
        p_note: String(formData.get('note') ?? '').slice(0, 300) || null,
        p_actor: adminActor(),
      },
    });
    if (result.error) redirect(`/withdrawals?error=${Object.keys(ERRORS).find((key) => result.error?.includes(key)) ?? 'failed'}`);
    revalidatePath('/withdrawals');
    revalidatePath('/revenue');
    redirect('/withdrawals?done=1');
  }

  return (
    <Shell>
      <PageHead title="CEO withdrawal" description="Record E-Space revenue you have moved out of eConfirm. Host money is never touched." />
      <LoadError error={available.error ?? history.error} what="platform balance" keyed={hasServiceRole} />
      {params.error ? (
        <Notice tone="error" title="Not recorded">
          {ERRORS[params.error] ?? ERRORS.failed}
        </Notice>
      ) : null}
      {params.done ? (
        <Notice tone="info" title="Withdrawal recorded">
          Posted to the ledger and the audit log.
        </Notice>
      ) : null}

      <div className="grid cols-3" style={{ marginBottom: 16 }}>
        <Metric label="Available" value={kes(availableKes)} hint="Released revenue, after eConfirm's fees" tone={availableKes > 0 ? 'good' : undefined} />
        <Metric label="Held" value={kes(heldKes)} hint="E-Space's share on bookings still in escrow: not withdrawable yet" />
        <Metric label="Withdrawn so far" value={kes(withdrawnKes)} hint={`${history.rows.length} withdrawal${history.rows.length === 1 ? '' : 's'}`} />
      </div>

      <Notice tone="warn" title="Send first, then record">
        Move the money out of E-Space&rsquo;s eConfirm balance yourself, then record it here with the transfer reference. This screen keeps the
        ledger true; it does not send money.
      </Notice>

      <SectionTitle>Record a withdrawal</SectionTitle>
      <form action={withdraw} className="card" style={{ display: 'grid', gap: 10, maxWidth: 520, padding: 16, marginBottom: 24 }}>
        {/* One key per form: submitting twice records once. */}
        <input type="hidden" name="key" value={randomUUID()} />
        <label>
          Amount (KES) <input name="amount" type="number" min={1} max={availableKes} step={1} required disabled={availableKes <= 0} />
        </label>
        <label>
          Sent to{' '}
          <select name="method" defaultValue="bank">
            <option value="bank">Company bank account</option>
            <option value="mpesa">M-Pesa</option>
          </select>
        </label>
        <label>
          Account or number <input name="destination" placeholder="e.g. KCB ****4821" required />
        </label>
        <label>
          Transfer reference <input name="reference" placeholder="Bank or M-Pesa reference" required />
        </label>
        <label>
          Note <input name="note" placeholder="Optional" />
        </label>
        <label>
          <input type="checkbox" name="confirm" /> I have already sent this money from eConfirm
        </label>
        <label>
          Admin password <input name="password" type="password" required autoComplete="current-password" />
        </label>
        <button className="btn primary" type="submit" disabled={availableKes <= 0}>
          Record withdrawal
        </button>
        {availableKes <= 0 ? <div className="dim">Nothing is available yet: revenue becomes available when a booking&rsquo;s escrow is released.</div> : null}
      </form>

      <SectionTitle count={history.rows.length}>History</SectionTitle>
      <Table head={['When', 'Amount', 'To', 'Reference', 'Balance before', 'By', 'Note']}>
        {history.rows.length ? (
          history.rows.map((row) => (
            <tr key={row.id}>
              <td className="nowrap">{when(row.created_at)}</td>
              <td className="num" style={{ fontWeight: 700 }}>
                {kes(row.amount_kes)}
              </td>
              <td>
                {row.method === 'mpesa' ? 'M-Pesa' : 'Bank'} · {row.destination}
              </td>
              <td className="mono">{row.provider_reference}</td>
              <td className="num">{kes(row.balance_before)}</td>
              <td>{row.actor}</td>
              <td className="dim">{row.note ?? ''}</td>
            </tr>
          ))
        ) : (
          <Empty>No withdrawals yet.</Empty>
        )}
      </Table>
    </Shell>
  );
}
