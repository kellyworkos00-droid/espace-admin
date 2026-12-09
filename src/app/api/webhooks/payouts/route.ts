import { NextResponse, type NextRequest } from 'next/server';

import { applyPayoutWebhook } from '@/lib/ops/payouts';

export const dynamic = 'force-dynamic';

/**
 * Payout status webhooks -> ops_withdraw_transition, HMAC-SHA256 signed
 * (x-ops-signature). Today only the mock provider uses it; a real eConfirm
 * payout webhook would land here the same way once they offer one.
 */
export async function POST(request: NextRequest) {
  const result = await applyPayoutWebhook(await request.text(), request.headers.get('x-ops-signature'));
  return NextResponse.json(result.body, { status: result.status });
}
