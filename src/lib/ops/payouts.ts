import 'server-only';

import { createHash, createHmac, timingSafeEqual } from 'crypto';

import { rpc, sb } from '@/lib/supabase';

import type { WithdrawAvailable } from './data';

/**
 * CEO withdrawal provider.
 *
 * eConfirm has no payout / transfer API (only /release per escrow and
 * /reversal), so a platform withdrawal cannot be sent by API:
 *   - 'manual' (production default): the request is recorded here; the owner
 *     sends it from the eConfirm dashboard, enters the reference, and
 *     platform_withdraw() posts the ledger. The fee is whatever eConfirm charges.
 *   - 'mock' (preview / local default): fixture balances and accounts, a quoted
 *     fee, and a signed simulated webhook through the real webhook route. The
 *     ledger is never touched.
 * OPS_PAYOUT_MODE=manual|mock overrides the default.
 */
export type PayoutMode = 'manual' | 'mock';

export function payoutMode(): PayoutMode {
  const forced = process.env.OPS_PAYOUT_MODE;
  if (forced === 'manual' || forced === 'mock') return forced;
  return process.env.VERCEL_ENV === 'production' ? 'manual' : 'mock';
}

export type PayoutAccount = { id: string; kind: 'mpesa' | 'bank'; label: string; masked: string; arrives: string; created_at: string; verified: boolean; usableAt: string | null };

const HOUR = 3_600_000;
export const MOCK_BALANCE: WithdrawAvailable = { platform_kes: 63_900, reserved_kes: 18_400, available_kes: 45_500 };

function mockAccounts(now = Date.now()): PayoutAccount[] {
  const mk = (id: string, kind: 'mpesa' | 'bank', label: string, masked: string, ageH: number): PayoutAccount => {
    const created = new Date(now - ageH * HOUR).toISOString();
    return { id, kind, label, masked, arrives: kind === 'mpesa' ? 'Arrives in minutes' : 'Arrives in 1 to 2 working days', created_at: created, verified: true, usableAt: ageH < 24 ? new Date(now - ageH * HOUR + 24 * HOUR).toISOString() : null };
  };
  return [mk('mock-mpesa', 'mpesa', 'M-Pesa', '0794 ••• 368', 24 * 30), mk('mock-bank', 'bank', 'Bank account', '••• 4412', 24 * 9), mk('mock-new', 'mpesa', 'M-Pesa (added today)', '0711 ••• 222', 3)];
}

export async function payoutAccounts(mode: PayoutMode): Promise<PayoutAccount[]> {
  if (mode === 'mock') return mockAccounts();
  const res = await sb<{ id: string; kind: 'mpesa' | 'bank'; label: string; masked: string; created_at: string; verified_at: string | null }>('ops_payout_accounts', {
    query: 'select=id,kind,label,masked,created_at,verified_at&disabled_at=is.null&order=created_at',
  });
  return res.rows.map((a) => {
    const usable = new Date(a.created_at).getTime() + 24 * HOUR;
    return { id: a.id, kind: a.kind, label: a.label, masked: a.masked, arrives: a.kind === 'mpesa' ? 'Arrives in minutes' : 'Arrives in 1 to 2 working days', created_at: a.created_at, verified: Boolean(a.verified_at), usableAt: usable > Date.now() ? new Date(usable).toISOString() : null };
  });
}

export async function withdrawBalance(mode: PayoutMode): Promise<WithdrawAvailable> {
  if (mode === 'mock') return MOCK_BALANCE;
  const r = await rpc<WithdrawAvailable>('ops_withdraw_available', {});
  return r.data ?? { platform_kes: 0, reserved_kes: 0, available_kes: 0 };
}

/** The payout fee. Mock: a fixed quote. Manual: eConfirm charges it when the owner sends; not quotable by API. */
export function quoteFee(mode: PayoutMode, kind: 'mpesa' | 'bank'): { kes: number; quoted: boolean } {
  if (mode === 'mock') return { kes: kind === 'mpesa' ? 50 : 100, quoted: true };
  return { kes: 0, quoted: false };
}

/* ------------------------------------------------------------ signed webhooks */

function webhookSecret() {
  return process.env.OPS_WEBHOOK_SECRET || createHash('sha256').update(`ops-webhook:${process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''}`).digest('hex');
}

export function signWebhook(body: string) {
  return createHmac('sha256', webhookSecret()).update(body).digest('hex');
}

export function webhookValid(body: string, signature: string | null) {
  if (!signature) return false;
  const expected = Buffer.from(signWebhook(body));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export type OpsWithdrawal = {
  id: string;
  request_key: string;
  mode: PayoutMode;
  amount_kes: number;
  fee_kes: number;
  method: 'mpesa' | 'bank';
  destination_masked: string;
  status: 'requested' | 'sent' | 'paid' | 'failed' | 'cancelled';
  reference: string | null;
  provider_ref: string | null;
  requested_by: string;
  requested_at: string;
  sent_at: string | null;
  paid_at: string | null;
  failed_at: string | null;
  failure_reason: string | null;
  events: { status: string; at: string; by: string }[];
  repeat?: boolean;
};

export async function withdrawalById(id: string): Promise<OpsWithdrawal | null> {
  const r = await sb<OpsWithdrawal>('ops_withdrawals', { query: `select=*&id=eq.${encodeURIComponent(id)}` });
  return r.rows[0] ?? null;
}

export async function recentWithdrawals(mode: PayoutMode, limit = 6): Promise<OpsWithdrawal[]> {
  const r = await sb<OpsWithdrawal>('ops_withdrawals', { query: `select=*&mode=eq.${mode}&order=requested_at.desc&limit=${limit}` });
  return r.rows;
}

/** Tell the owner on every withdrawal (push through the app's notification pipeline). */
export async function notifyOwner(ownerEmail: string, title: string, body: string) {
  const profile = await sb<{ id: string }>('profiles', { query: `select=id&email=eq.${encodeURIComponent(ownerEmail)}&limit=1` });
  const id = profile.rows[0]?.id;
  if (!id) return false;
  const r = await rpc('send_notification', {
    p_profile: id,
    p_category: 'money',
    p_title: title,
    p_body: body,
    p_route: '/wallet',
    p_params: {},
    p_essential: true,
    p_kind: 'ops_withdrawal',
    p_dedupe_key: null,
    p_collapse_key: null,
    p_meta: {},
  });
  return !r.error;
}

/**
 * The payout webhook handler: verifies the HMAC signature, then applies the
 * status through ops_withdraw_transition. Used by /api/webhooks/payouts and,
 * in mock mode, by the status poll (a preview sits behind Vercel login, so it
 * cannot call its own public URL).
 */
export async function applyPayoutWebhook(raw: string, signature: string | null): Promise<{ status: number; body: Record<string, unknown> }> {
  if (!webhookValid(raw, signature)) return { status: 401, body: { error: 'bad signature' } };
  let body: { withdrawal?: string; status?: string; provider_ref?: string; error?: string };
  try {
    body = JSON.parse(raw);
  } catch {
    return { status: 400, body: { error: 'bad payload' } };
  }
  if (!body.withdrawal || !['paid', 'failed'].includes(String(body.status))) return { status: 400, body: { error: 'bad payload' } };
  const r = await rpc('ops_withdraw_transition', { p_id: body.withdrawal, p_status: body.status, p_reference: null, p_provider_ref: body.provider_ref ?? null, p_error: body.error ?? null, p_actor: 'econfirm-webhook' });
  if (r.error && !/bad_transition/.test(r.error)) return { status: 409, body: { error: r.error } };
  return { status: 200, body: { ok: true } };
}
