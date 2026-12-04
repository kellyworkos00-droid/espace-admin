import { requireAdmin } from '@/lib/auth';
import { sb } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

/**
 * Revenue CSV: one row per booking with a fee snapshot, everything needed to
 * test the fee model in a spreadsheet (type, rule, base, each fee, refunds).
 */
const COLUMNS = [
  'id',
  'created_at',
  'listing_id',
  'request_status',
  'payment_status',
  'fee_rule_id',
  'host_fee_bps',
  'guest_fee_bps',
  'fee_base_amount',
  'service_fee_amount',
  'host_fee_amount',
  'host_payout_amount',
  'platform_revenue_amount',
  'deposit_kes',
  'refund_rent_amount',
  'service_fee_refunded_amount',
  'host_fee_reversed_amount',
  'deposit_refunded_amount',
  'refund_cash_kes',
  'cancelled_by',
] as const;

function cell(value: unknown) {
  if (value == null) return '';
  const text = String(value);
  // Quote anything with a comma, quote or newline; neutralise formula injection.
  const safe = /^[=+\-@]/.test(text) && Number.isNaN(Number(text)) ? `'${text}` : text;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export async function GET() {
  await requireAdmin();
  const [bookings, listings] = await Promise.all([
    sb<Record<string, unknown>>('bookings', { query: `select=${COLUMNS.join(',')}&fee_rule_id=not.is.null&order=created_at.asc&limit=20000` }),
    sb<{ id: string; listing_category: string | null; stay_type: string | null }>('listings', { query: 'select=id,listing_category,stay_type&limit=5000' }),
  ]);
  if (bookings.error) return new Response(bookings.error, { status: 500 });
  const typeOf = new Map(listings.rows.map((row) => [row.id, row.listing_category ?? (row.stay_type === 'short_stay' ? 'short_stay' : 'rental')]));

  const header = [...COLUMNS.slice(0, 3), 'listing_type', ...COLUMNS.slice(3)];
  const lines = [header.join(',')];
  for (const row of bookings.rows) {
    const values = header.map((column) => (column === 'listing_type' ? typeOf.get(String(row.listing_id)) ?? '' : row[column]));
    lines.push(values.map(cell).join(','));
  }
  const day = new Date().toISOString().slice(0, 10);
  return new Response(lines.join('\n') + '\n', {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="espace-revenue-${day}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
