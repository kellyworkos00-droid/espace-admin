import { NextResponse, type NextRequest } from 'next/server';

import { actorOf, getOps, stepUp } from '@/lib/ops/auth';
import { audit } from '@/lib/ops/data';
import { kes } from '@/lib/ops/format';
import { MOCK_BALANCE, applyPayoutWebhook, notifyOwner, payoutAccounts, payoutMode, quoteFee, signWebhook, withdrawalById, type OpsWithdrawal } from '@/lib/ops/payouts';
import { rpc } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

const ERRORS: [RegExp, string][] = [
  [/over_available:(\d+)/, 'That’s more than the KES $1 available.'],
  [/below_minimum/, 'The minimum is KES 100.'],
  [/account_too_new/, 'A new payout account waits 24 hours before its first use.'],
  [/account_not_verified/, 'Confirm this payout account first (Settings → Payout accounts).'],
  [/no_account/, 'Pick where to send it.'],
  [/needs_reference/, 'Enter the eConfirm or bank reference.'],
  [/bad_transition/, 'That step has already happened.'],
];

function friendly(error: string) {
  for (const [re, msg] of ERRORS) {
    const m = error.match(re);
    if (m) return msg.replace('$1', m[1] ? Number(m[1]).toLocaleString('en-KE') : '');
  }
  return 'The withdrawal was refused. Nothing was sent.';
}

/**
 * POST {op:'request', key, amount, account, code}   owner + a FRESH authenticator code
 * POST {op:'reference', id, reference}             manual mode: sent from eConfirm -> posts the ledger
 * POST {op:'paid', id}                             manual mode: confirmed paid
 * GET  ?id=                                        status (mock: also delivers the simulated webhook)
 */
export async function POST(request: NextRequest) {
  const ops = await getOps();
  if (!ops) return NextResponse.json({ error: 'Your session ended. Sign in again.' }, { status: 401 });
  if (ops.role !== 'owner') return NextResponse.json({ error: 'Only the owner can withdraw revenue.' }, { status: 403 });
  const body = (await request.json().catch(() => ({}))) as Record<string, string | number>;
  const mode = payoutMode();
  const actor = actorOf(ops);

  if (body.op === 'request') {
    const key = String(body.key ?? '');
    const amount = Math.floor(Number(body.amount));
    const code = String(body.code ?? '').replace(/\D/g, '');
    if (!/^[A-Za-z0-9-]{16,80}$/.test(key)) return NextResponse.json({ error: 'Bad request.' }, { status: 400 });
    const step = await stepUp(ops, code);
    if (!step.ok) {
      await audit(actor, 'platform_withdrawal_code_rejected', { mode, amount });
      return NextResponse.json({ error: step.error }, { status: 401 });
    }
    const account = (await payoutAccounts(mode)).find((a) => a.id === String(body.account));
    if (!account) return NextResponse.json({ error: 'Pick where to send it.' }, { status: 422 });
    if (mode === 'mock' && account.usableAt) return NextResponse.json({ error: 'A new payout account waits 24 hours before its first use.' }, { status: 422 });
    const fee = quoteFee(mode, account.kind);
    const r = await rpc<OpsWithdrawal>('ops_withdraw_request', {
      p_key: key,
      p_mode: mode,
      p_amount: amount,
      p_fee: fee.kes,
      p_account: mode === 'manual' ? account.id : null,
      p_method: account.kind,
      p_destination_masked: `${account.label} ${account.masked}`,
      p_actor: actor,
      p_mock_available: mode === 'mock' ? MOCK_BALANCE.available_kes : null,
    });
    if (r.error || !r.data) return NextResponse.json({ error: friendly(r.error ?? '') }, { status: 422 });
    let w = r.data;
    if (!w.repeat) {
      if (mode === 'mock') {
        const sent = await rpc<OpsWithdrawal>('ops_withdraw_transition', { p_id: w.id, p_status: 'sent', p_reference: null, p_provider_ref: `MOCK-${w.id.slice(0, 8).toUpperCase()}`, p_error: null, p_actor: 'mock-econfirm' });
        if (sent.data) w = sent.data;
      }
      await notifyOwner(ops.email, `Withdrawal of ${kes(amount)} requested`, `${kes(amount)} to ${account.label} ${account.masked}${mode === 'mock' ? ' (mock mode: no money moves)' : '. Send it from the eConfirm dashboard, then enter the reference.'}`);
    }
    return NextResponse.json({ withdrawal: w, repeat: Boolean(w.repeat), mode });
  }

  if (mode === 'manual' && (body.op === 'reference' || body.op === 'paid')) {
    const id = String(body.id ?? '');
    const status = body.op === 'reference' ? 'sent' : 'paid';
    const r = await rpc<OpsWithdrawal>('ops_withdraw_transition', { p_id: id, p_status: status, p_reference: body.op === 'reference' ? String(body.reference ?? '') : null, p_provider_ref: null, p_error: null, p_actor: actor });
    if (r.error) return NextResponse.json({ error: friendly(r.error) }, { status: 422 });
    if (status === 'paid' && r.data) await notifyOwner(ops.email, `${kes(r.data.amount_kes)} withdrawal paid`, `Reference ${r.data.reference ?? '—'}.`);
    return NextResponse.json({ withdrawal: r.data });
  }
  return NextResponse.json({ error: 'Unknown request.' }, { status: 400 });
}

export async function GET(request: NextRequest) {
  const ops = await getOps();
  if (!ops || ops.role !== 'owner') return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
  const id = request.nextUrl.searchParams.get('id') ?? '';
  let w = await withdrawalById(id);
  if (!w) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  // Mock provider: the "Paid" webhook arrives ~6 s after sending, through the real signed webhook route.
  if (w.mode === 'mock' && w.status === 'sent' && w.sent_at && Date.now() - new Date(w.sent_at).getTime() > 6000) {
    const payload = JSON.stringify({ withdrawal: w.id, status: 'paid', provider_ref: w.provider_ref });
    await applyPayoutWebhook(payload, signWebhook(payload));
    w = (await withdrawalById(id)) ?? w;
  }
  return NextResponse.json({ withdrawal: w });
}
