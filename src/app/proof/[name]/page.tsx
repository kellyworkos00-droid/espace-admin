import { notFound } from 'next/navigation';

import { OpsFrame } from '@/components/ops/frame';
import { PayoutTable } from '@/components/ops/payout-table';
import { RefundPanel, allPass, type RefundView } from '@/components/ops/refund-panel';
import { Pill, btn } from '@/components/ops/ui';
import { isLocalPreviewEnv } from '@/lib/ops/auth';
import type { PayoutRow } from '@/lib/ops/data';

export const dynamic = 'force-dynamic';

/**
 * PROOF FIXTURES ONLY. 404 unless this is a local preview (never Vercel) with
 * OPS_PROOF_FIXTURES=1. Renders the real components with fixed data for the
 * scenes live data can't show without faking records: a refund with a failing
 * check then passing, and payouts with rows selected.
 */
const HOUR = 3_600_000;

function refund(pass: boolean): RefundView {
  return {
    title: 'Jane A. · 1-bedroom apartment, Kilimani',
    subtitle: 'Booking #BK-2291 · rental · paid 20:14 · move-in 6 Dec · Spacer: Kelly W. (agent)',
    endsAt: new Date(Date.now() + HOUR + 12 * 60_000).toISOString(),
    status: pass ? 'waiting' : 'checks_failed',
    reason: 'Not as listed',
    report: 'The photos showed a tiled kitchen and a balcony. The unit has no balcony and the kitchen is half the size. Water was off when I visited.',
    evidence: [],
    choice: 'Get a refund',
    spacerReply: null,
    spacerName: 'Kelly',
    disputed: false,
    history: '2 bookings · 0 upheld issues',
    photoGps: 'Photo GPS: 6 of 6 within 100 m of the pin ✓',
    checks: { escrow_held: true, settled: pass, single_live_refund: true, amount_ok: true, abuse_ok: true, history_30d: 0 },
    escrowKes: 52_500,
    lines: [
      { label: 'First month’s rent', kes: 25_000 },
      { label: 'Deposit', kes: 25_000 },
      { label: 'Service fee', kes: 2_500 },
    ],
    totalKes: 51_975,
    destination: '0723 ••• 618',
    providerFeeKept: 525,
  };
}

const PAYOUTS: PayoutRow[] = [
  { key: 'a', source: 'payout_request', id: 'a', amount_kes: 51_250, send_to: 'M-Pesa 0712 ••• 204', status: 'pending', failure_reason: null, created_at: new Date(Date.now() - 2 * HOUR).toISOString(), finished_at: null, spacer: { id: '1', name: 'Kelly Wanjiru', kind: 'agent', id_status: 'verified' }, first_payout: true, number_age_days: 8 },
  { key: 'b', source: 'payout_request', id: 'b', amount_kes: 10_450, send_to: 'M-Pesa 0722 ••• 981', status: 'pending', failure_reason: null, created_at: new Date(Date.now() - 5 * HOUR).toISOString(), finished_at: null, spacer: { id: '2', name: 'Urban Host Kenya', kind: 'bnb_host', id_status: 'verified' }, first_payout: false, number_age_days: 40 },
  { key: 'c', source: 'payout_request', id: 'c', amount_kes: 6_800, send_to: 'M-Pesa 0733 ••• 517', status: 'pending', failure_reason: null, created_at: new Date(Date.now() - 26 * HOUR).toISOString(), finished_at: null, spacer: { id: '3', name: 'Amina Hassan', kind: 'bnb_host', id_status: 'submitted' }, first_payout: true, number_age_days: 3 },
  { key: 'd', source: 'withdrawal', id: 'd', amount_kes: 24_000, send_to: 'M-Pesa 0701 ••• 330', status: 'processing', failure_reason: null, created_at: new Date(Date.now() - 12 * 60_000).toISOString(), finished_at: null, spacer: { id: '4', name: 'John Mwangi', kind: 'property_manager', id_status: 'verified' }, first_payout: false, number_age_days: 90 },
  { key: 'e', source: 'withdrawal', id: 'e', amount_kes: 3_200, send_to: 'M-Pesa 0790 ••• 112', status: 'failed', failure_reason: 'Number not on M-Pesa', created_at: new Date(Date.now() - 3 * HOUR).toISOString(), finished_at: null, spacer: { id: '5', name: 'Brian Otieno', kind: 'landlord', id_status: 'verified' }, first_payout: false, number_age_days: 12 },
];

export default async function Proof({ params }: { params: Promise<{ name: string }> }) {
  if (!isLocalPreviewEnv() || process.env.OPS_PROOF_FIXTURES !== '1') notFound();
  const { name } = await params;
  const banner = <Pill tone="amber">Proof fixture (local only, never deployed)</Pill>;
  if (name === 'refund-fail' || name === 'refund-pass') {
    const v = refund(name === 'refund-pass');
    const ok = allPass(v.checks) && v.status !== 'checks_failed';
    return (
      <OpsFrame>
        <div className="px-6 pt-4">{banner}</div>
        <RefundPanel
          v={v}
          actions={
            <div className="flex flex-wrap items-center gap-2 rounded-[12px] border border-border bg-card px-3.5 py-3">
              <input placeholder="Reason (required)" className={btn.input + ' flex-1'} />
              <button type="button" disabled={!ok} className={btn.primary} data-testid="refund-now">
                Refund now
              </button>
              <button type="button" className={btn.secondary}>
                Hold for review
              </button>
              <button type="button" className={btn.danger}>
                Reject (keep in escrow)
              </button>
              <span className="ml-auto text-[12px] text-muted">{ok ? '' : 'Refund now unlocks when every check passes · '}Every action needs a reason and goes to the audit log</span>
            </div>
          }
        />
      </OpsFrame>
    );
  }
  if (name === 'payouts') {
    return (
      <OpsFrame>
        <div className="flex items-center gap-3 border-b border-border px-7 py-3">
          <h1 className="m-0 text-[16px] font-semibold">Payouts</h1>
          {banner}
        </div>
        <PayoutTable rows={PAYOUTS} tab="action" mode="mock" error={null} />
      </OpsFrame>
    );
  }
  notFound();
}
