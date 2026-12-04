import { Shell } from '@/components/shell';
import { Empty, LoadError, Metric, Notice, PageHead, SectionTitle, Table, kes } from '@/components/ui';
import { requireAdmin } from '@/lib/auth';
import { loadTestMetrics } from '@/lib/fee-test-metrics';
import { hasServiceRole, sb } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

/**
 * Revenue, from what each booking recorded.
 *
 * Every booking carries a fee snapshot written once when it was made
 * (compute_fees): the rule, the fee base, the service fee, the host fee and
 * what the Spacer receives. Cancellations record what was refunded and how
 * much host fee was reversed. So these figures are read, never modelled, and
 * a fee change next year cannot rewrite this year.
 *
 *   Earned     released bookings: service fee + host fee, less refunds
 *   Pending    the same on bookings still held in escrow
 *   Available  the platform account in the ledger (after eConfirm's fees)
 *   Forgone    what the 0% launch offer gave up, priced at the 10% placeholder
 */

type Month = {
  month: string;
  listing_type: string | null;
  paid_bookings: number;
  cancelled_bookings: number;
  gross_booking_value: number;
  service_fees_gross: number;
  host_fees_gross: number;
  refunds_reversals: number;
  fee_base: number;
  service_fees: number;
  host_fees: number;
  forgone_at_10pct: number;
};
type Booking = {
  id: string;
  payment_status: string | null;
  request_status: string | null;
  host_fee_bps: number | null;
  fee_base_amount: number | null;
  service_fee_amount: number | null;
  host_fee_amount: number | null;
  service_fee_refunded_amount: number | null;
  host_fee_reversed_amount: number | null;
  platform_revenue_amount: number | null;
};
type Balance = { owner_type: string; owner_id: string | null; balance_kes: number };
type Rule = { id: number; listing_type: string; host_fee_bps: number; valid_from: string; valid_to: string | null; label: string | null };

const TYPE_LABEL: Record<string, string> = { short_stay: 'BnB', rental: 'Rental', commercial: 'Commercial' };
const n = (value: unknown) => Number(value ?? 0) || 0;

export default async function RevenuePage() {
  await requireAdmin();

  const [months, bookings, balances, rules, test] = await Promise.all([
    sb<Month>('fee_revenue_monthly', { query: 'select=*&order=month.desc,listing_type.asc&limit=500' }),
    sb<Booking>('bookings', {
      query:
        'select=id,payment_status,request_status,host_fee_bps,fee_base_amount,service_fee_amount,host_fee_amount,service_fee_refunded_amount,host_fee_reversed_amount,platform_revenue_amount&fee_rule_id=not.is.null&limit=10000',
    }),
    sb<Balance>('ledger_balances', { query: 'select=owner_type,owner_id,balance_kes&owner_id=is.null' }),
    sb<Rule>('fee_rules', { query: 'select=id,listing_type,host_fee_bps,valid_from,valid_to,label&order=valid_from.asc' }),
    loadTestMetrics(),
  ]);

  const kept = (b: Booking) => n(b.service_fee_amount) - n(b.service_fee_refunded_amount) + n(b.host_fee_amount) - n(b.host_fee_reversed_amount);
  const released = bookings.rows.filter((b) => b.payment_status === 'released');
  const held = bookings.rows.filter((b) => b.payment_status === 'held' && !['cancelled', 'declined'].includes(b.request_status ?? ''));
  const earned = released.reduce((total, b) => total + kept(b), 0);
  const pending = held.reduce((total, b) => total + n(b.platform_revenue_amount), 0);
  const balanceOf = (type: string) => n(balances.rows.find((row) => row.owner_type === type)?.balance_kes);
  const available = balanceOf('platform');
  const inEscrow = balanceOf('tenant_escrow') + balanceOf('deposit_hold');

  // The launch offer: a 0% rule in force for rentals.
  const now = Date.now();
  const offer = rules.rows.find(
    (rule) => rule.listing_type === 'rental' && rule.host_fee_bps === 0 && Date.parse(rule.valid_from) <= now && rule.valid_to && now < Date.parse(rule.valid_to)
  );
  const daysLeft = offer?.valid_to ? Math.ceil((Date.parse(offer.valid_to) - now) / 86_400_000) : null;
  const zero = bookings.rows.filter((b) => b.host_fee_bps === 0 && ['held', 'released'].includes(b.payment_status ?? ''));
  const forgone = zero.reduce((total, b) => total + Math.floor((n(b.fee_base_amount) * 1000 + 5000) / 10000), 0);
  const zeroBase = zero.reduce((total, b) => total + n(b.fee_base_amount), 0);
  const zeroServiceEarned = zero.reduce((total, b) => total + n(b.service_fee_amount) - n(b.service_fee_refunded_amount), 0);

  // Test metrics per type, across every month.
  const byType = new Map<string, { paid: number; cancelled: number; base: number; service: number; host: number }>();
  for (const row of months.rows) {
    const key = row.listing_type ?? 'unknown';
    const entry = byType.get(key) ?? { paid: 0, cancelled: 0, base: 0, service: 0, host: 0 };
    entry.paid += n(row.paid_bookings);
    entry.cancelled += n(row.cancelled_bookings);
    entry.base += n(row.fee_base);
    entry.service += n(row.service_fees);
    entry.host += n(row.host_fees);
    byType.set(key, entry);
  }
  const rate = (part: number, whole: number) => (whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : '—');

  return (
    <Shell>
      <PageHead
        title="Revenue"
        description="Read from each booking's fee snapshot and the escrow ledger. Nothing here is projected."
        action={
          <a className="btn small" href="/revenue/export">
            Export CSV
          </a>
        }
      />
      <LoadError error={months.error ?? bookings.error} what="revenue" keyed={hasServiceRole} />

      <div className="grid cols-4" style={{ marginBottom: 16 }}>
        <Metric label="Earned" value={kes(earned)} hint={`${released.length} released booking${released.length === 1 ? '' : 's'}, after refunds`} />
        <Metric label="Platform: held" value={kes(pending)} hint={`E-Space's share on ${held.length} booking${held.length === 1 ? '' : 's'} still in the refund/dispute window`} />
        <Metric label="Platform: available" value={kes(available)} hint="Released revenue in the ledger, after eConfirm's fees" tone={available < 0 ? 'bad' : undefined} />
        <Metric label="Held in escrow" value={kes(inEscrow)} hint="Guests' money incl. deposits; not E-Space's" />
      </div>

      <SectionTitle>Rental launch offer</SectionTitle>
      {offer ? (
        <div className="grid cols-3" style={{ marginBottom: 16 }}>
          <Metric label="Days left" value={daysLeft ?? '—'} hint={`0% host fee until the end of ${new Date(Date.parse(offer.valid_to!) - 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Nairobi' })}`} tone="info" />
          <Metric label="Rental service fees earned" value={kes(zeroServiceEarned)} hint={`${zero.length} booking${zero.length === 1 ? '' : 's'} at 0%, ${kes(zeroBase)} first-month rent`} />
          <Metric label="Host fees waived (forgone)" value={kes(forgone)} hint="What the 10% placeholder would have earned" tone={forgone > 0 ? 'warn' : undefined} />
        </div>
      ) : (
        <Notice tone="info" title="No launch offer in force">
          Rentals are on a standard host fee.
        </Notice>
      )}

      <SectionTitle count={byType.size}>Test metrics by type</SectionTitle>
      <Table head={['Type', 'Paid bookings', 'Cancelled', 'Cancel rate', 'Fee base', 'Service fees', 'Host fees', 'Take rate']}>
        {byType.size ? (
          [...byType.entries()].map(([type, entry]) => (
            <tr key={type}>
              <td style={{ fontWeight: 700 }}>{TYPE_LABEL[type] ?? type}</td>
              <td className="num">{entry.paid}</td>
              <td className="num">{entry.cancelled}</td>
              <td className="num">{rate(entry.cancelled, entry.paid + entry.cancelled)}</td>
              <td className="num">{kes(entry.base)}</td>
              <td className="num">{kes(entry.service)}</td>
              <td className="num">{kes(entry.host)}</td>
              <td className="num">{rate(entry.service + entry.host, entry.base)}</td>
            </tr>
          ))
        ) : (
          <Empty>No booking has a fee snapshot yet. Each new booking adds one.</Empty>
        )}
      </Table>

      <SectionTitle count={months.rows.length}>By month and type</SectionTitle>
      <Table head={['Month (EAT)', 'Type', 'Bookings', 'Gross booking value', 'Service fees', 'Host fees', 'Refunds / reversals', 'Net revenue', 'Per booking', 'Forgone (0%)']}>
        {months.rows.length ? (
          months.rows.map((row) => {
            const netRevenue = n(row.service_fees_gross) + n(row.host_fees_gross) - n(row.refunds_reversals);
            return (
              <tr key={`${row.month}-${row.listing_type}`}>
                <td className="mono">{row.month}</td>
                <td>{TYPE_LABEL[row.listing_type ?? ''] ?? row.listing_type}</td>
                <td className="num">{n(row.paid_bookings)}</td>
                <td className="num">{kes(row.gross_booking_value)}</td>
                <td className="num">{kes(row.service_fees_gross)}</td>
                <td className="num">{kes(row.host_fees_gross)}</td>
                <td className="num">{n(row.refunds_reversals) ? `−${kes(row.refunds_reversals)}` : '—'}</td>
                <td className="num" style={{ fontWeight: 700 }}>{kes(netRevenue)}</td>
                <td className="num">{n(row.paid_bookings) ? kes(Math.round(netRevenue / n(row.paid_bookings))) : '—'}</td>
                <td className="num">{n(row.forgone_at_10pct) > 0 ? kes(row.forgone_at_10pct) : '—'}</td>
              </tr>
            );
          })
        ) : (
          <Empty>Nothing yet.</Empty>
        )}
      </Table>

      <SectionTitle>The rental test (0% host fee)</SectionTitle>
      <div style={{ marginBottom: 8 }}>
        <a className="btn small" href="/revenue/test-metrics">
          Export test metrics CSV
        </a>
      </div>
      <div className="grid cols-4" style={{ marginBottom: 12 }}>
        <Metric label="Revenue share: rentals" value={test.totals.rentalShare == null ? '—' : `${test.totals.rentalShare}%`} hint={`BnB ${kes(test.totals.revenueBnb)} · Rentals ${kes(test.totals.revenueRental)}`} />
        <Metric label="Inquiry → booking" value={`${test.totals.conversionRental ?? '—'}% rentals`} hint={`${test.totals.conversionBnb ?? '—'}% BnBs`} />
        <Metric label="Rental Spacers active after 90 days" value={test.retention.rate == null ? '—' : `${test.retention.rate}%`} hint={`${test.retention.active} of ${test.retention.cohort} with a live listing`} />
        <Metric
          label="Leakage signals"
          value={test.months.reduce((t, m) => t + m.longChatsNoBooking, 0)}
          hint={`5+ message chats with no booking · ${test.months.reduce((t, m) => t + m.offAppMessages + m.offAppReports, 0)} off-app payment flags`}
        />
      </div>
      <Table head={['Month (EAT)', 'New rentals (owner / agent)', 'Placements', 'Revenue per placement', 'Rental inquiries → booked', 'BnB inquiries → booked', '5+ msg, no booking', 'Off-app flags']}>
        {test.months.length ? (
          test.months.map((m) => (
            <tr key={m.month}>
              <td className="mono">{m.month}</td>
              <td className="num">
                {m.rentalListingsOwner} / {m.rentalListingsAgent}
              </td>
              <td className="num">{m.rentalPlacements}</td>
              <td className="num">{m.revenuePerPlacement == null ? '—' : kes(m.revenuePerPlacement)}</td>
              <td className="num">
                {m.inquiriesRental} → {m.bookingsFromInquiriesRental}
              </td>
              <td className="num">
                {m.inquiriesBnb} → {m.bookingsFromInquiriesBnb}
              </td>
              <td className="num">{m.longChatsNoBooking}</td>
              <td className="num">{m.offAppMessages + m.offAppReports}</td>
            </tr>
          ))
        ) : (
          <Empty>No activity yet.</Empty>
        )}
      </Table>
      <div className="dim" style={{ marginTop: 6 }}>
        Review quarterly. The 10% rental rule from 2028 is a placeholder, not a commitment: decide it from these numbers. Off-app flags use the
        same detection as the app&rsquo;s chat warning, plus &ldquo;Asked me to pay outside the app&rdquo; reports.
      </div>

      <div style={{ marginTop: 16 }}>
        <Notice tone="info" title="How these are counted">
          Fee base: the stay price after discounts (BnB) or the first month&rsquo;s rent (rentals, commercial), never deposits. A cancelled
          booking keeps whatever service fee and host fee were not refunded. eConfirm&rsquo;s own fee is an expense in the ledger, so the
          platform balance is lower than the fees earned by that amount.
        </Notice>
      </div>
    </Shell>
  );
}
