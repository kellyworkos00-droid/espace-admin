import { NextResponse, type NextRequest } from 'next/server';

import { getOps } from '@/lib/ops/auth';
import { audit, opsLedger } from '@/lib/ops/data';

export const dynamic = 'force-dynamic';

/** Ledger as CSV (up to 5,000 lines, newest first). Finance and owner only. */
export async function GET(request: NextRequest) {
  const ops = await getOps();
  if (!ops || !['owner', 'finance'].includes(ops.role)) return new NextResponse('Not allowed', { status: 403 });
  const q = request.nextUrl.searchParams.get('q');
  const rows = [];
  for (let offset = 0; offset < 5000; offset += 100) {
    const page = await opsLedger(q, 100, offset);
    const batch = page.data?.rows ?? [];
    rows.push(...batch);
    if (batch.length < 100) break;
  }
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [
    'time,transaction,type,booking,account,owner,amount_kes,reference,provider_ref',
    ...rows.map((r) => [r.created_at, r.txn_id, r.type, r.booking_id, r.owner_type, r.owner_name, r.amount, r.reference, r.provider_ref].map(esc).join(',')),
  ].join('\n');
  await audit(`${ops.email} (${ops.role})`, 'ledger_exported', { rows: rows.length, q });
  return new NextResponse(csv, {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="e-space-ledger-${new Date().toISOString().slice(0, 10)}.csv"` },
  });
}
