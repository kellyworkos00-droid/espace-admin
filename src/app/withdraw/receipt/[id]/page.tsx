import { notFound, redirect } from 'next/navigation';

import { getOps } from '@/lib/ops/auth';
import { kes } from '@/lib/ops/format';
import { withdrawalById } from '@/lib/ops/payouts';

import { PrintButton } from './print-button';

export const dynamic = 'force-dynamic';

/** A printable receipt: the browser's "Save as PDF" turns it into the PDF. */
export default async function Receipt({ params }: { params: Promise<{ id: string }> }) {
  const ops = await getOps();
  if (!ops) redirect('/login');
  if (ops.role !== 'owner') notFound();
  const w = await withdrawalById((await params).id);
  if (!w) notFound();
  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Nairobi' }) + ' EAT' : '—');
  const rows: [string, string][] = [
    ['Amount', kes(w.amount_kes)],
    ['eConfirm payout fee', w.fee_kes ? `− ${kes(w.fee_kes)}` : 'Charged by eConfirm'],
    ['You receive', kes(Math.max(w.amount_kes - w.fee_kes, 0))],
    ['To', w.destination_masked],
    ['Reference', w.provider_ref ?? w.reference ?? '—'],
    ['Requested', when(w.requested_at)],
    ['Sent', when(w.sent_at)],
    ['Paid', when(w.paid_at)],
    ['Status', w.status],
    ['Requested by', w.requested_by],
    ['Mode', w.mode === 'mock' ? 'Mock (no money moved)' : 'Live (manual send through eConfirm)'],
  ];
  return (
    <main style={{ background: '#fff', color: '#111', minHeight: '100vh', padding: 40, fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div style={{ maxWidth: 560, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong style={{ fontSize: 18 }}>E-Space · Revenue withdrawal receipt</strong>
          <PrintButton />
        </div>
        <table style={{ borderCollapse: 'collapse', width: '100%', fontVariantNumeric: 'tabular-nums' }}>
          <tbody>
            {rows.map(([k, v]) => (
              <tr key={k}>
                <td style={{ padding: '8px 0', borderBottom: '1px solid #ddd', color: '#555' }}>{k}</td>
                <td style={{ padding: '8px 0', borderBottom: '1px solid #ddd', textAlign: 'right' }}>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <span style={{ color: '#777', fontSize: 12 }}>Withdrawal {w.id}. Recorded in the E-Space ledger and audit log.</span>
      </div>
    </main>
  );
}
