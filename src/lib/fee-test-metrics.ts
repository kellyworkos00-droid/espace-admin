import 'server-only';

import { sb } from '@/lib/supabase';

/**
 * Measuring the rental test (0% host fee until 31 Dec 2027): the numbers the
 * post-2027 rental fee is decided from, reviewed every quarter. Read from
 * listings, booking fee snapshots, message threads and reports. Months are
 * Kenya time.
 */

type ListingRow = { id: string; owner_profile_id: string | null; listing_category: string | null; stay_type: string | null; host_type: string | null; created_at: string | null; is_paused: boolean | null };
type BookingRow = {
  id: string;
  listing_id: string | null;
  guest_profile_id: string | null;
  created_at: string;
  payment_status: string | null;
  fee_rule_id: number | null;
  service_fee_amount: number | null;
  host_fee_amount: number | null;
  service_fee_refunded_amount: number | null;
  host_fee_reversed_amount: number | null;
};
type MessageRow = { thread_key: string | null; listing_id: string | null; sender_profile_id: string | null; recipient_profile_id: string | null; body: string | null; sent_at: string };
type ReportRow = { reason: string | null; created_at: string };

export type MonthMetrics = {
  month: string;
  rentalListingsOwner: number;
  rentalListingsAgent: number;
  rentalPlacements: number;
  rentalRevenue: number;
  revenuePerPlacement: number | null;
  inquiriesRental: number;
  bookingsFromInquiriesRental: number;
  inquiriesBnb: number;
  bookingsFromInquiriesBnb: number;
  longChatsNoBooking: number;
  offAppMessages: number;
  offAppReports: number;
  revenueBnb: number;
  revenueRental: number;
};

export type TestMetrics = {
  months: MonthMetrics[];
  retention: { cohort: number; active: number; rate: number | null };
  totals: { revenueBnb: number; revenueRental: number; rentalShare: number | null; conversionRental: number | null; conversionBnb: number | null };
  errors: string[];
};

const PAID = new Set(['held', 'released', 'refunded']);
const monthOf = (iso: string | null | undefined) => (iso ? new Date(Date.parse(iso) + 3 * 3600_000).toISOString().slice(0, 7) : null);
const kindOf = (l: ListingRow | undefined) => {
  const t = l?.listing_category ?? (l?.stay_type === 'short_stay' ? 'short_stay' : 'rental');
  return t === 'short_stay' ? 'bnb' : 'rental'; // commercial counts with rentals (same fee rules)
};
const net = (b: BookingRow) => Number(b.service_fee_amount ?? 0) - Number(b.service_fee_refunded_amount ?? 0) + Number(b.host_fee_amount ?? 0) - Number(b.host_fee_reversed_amount ?? 0);

/** Mirror of the app's asksForOffAppPayment (src/lib/profile-rules.ts): the same scam detection. */
export function asksForOffAppPayment(text: string): boolean {
  const lower = text.toLowerCase();
  if (/\bpay\s+me\b/.test(lower)) return true;
  if (/\bsend\s+(it\s+|the\s+money\s+|money\s+|cash\s+)?(to\s+)?my\s+(number|no\.?|line|phone|m-?pesa)\b/.test(lower)) return true;
  if (/\b(paybill|till\s+(number|no))\b/.test(lower)) return true;
  const digits = text.replace(/[\s().-]/g, '');
  return /(?:\+?254|0)(7|1)\d{8}(?!\d)/.test(digits);
}

export async function loadTestMetrics(): Promise<TestMetrics> {
  const since = new Date(Date.now() - 400 * 86_400_000).toISOString();
  const [listings, bookings, messages, reports] = await Promise.all([
    sb<ListingRow>('listings', { query: 'select=id,owner_profile_id,listing_category,stay_type,host_type,created_at,is_paused&limit=10000' }),
    sb<BookingRow>('bookings', {
      query: 'select=id,listing_id,guest_profile_id,created_at,payment_status,fee_rule_id,service_fee_amount,host_fee_amount,service_fee_refunded_amount,host_fee_reversed_amount&limit=20000',
    }),
    sb<MessageRow>('messages', { query: `select=thread_key,listing_id,sender_profile_id,recipient_profile_id,body,sent_at&sent_at=gte.${since}&order=sent_at.asc&limit=50000` }),
    sb<ReportRow>('listing_reports', { query: `select=reason,created_at&reason=eq.off_platform_payment&created_at=gte.${since}&limit=5000` }),
  ]);
  const errors = [listings.error, bookings.error, messages.error, reports.error].filter(Boolean) as string[];
  const listingById = new Map(listings.rows.map((l) => [l.id, l]));
  const months = new Map<string, MonthMetrics>();
  const row = (month: string) => {
    let m = months.get(month);
    if (!m) {
      m = {
        month, rentalListingsOwner: 0, rentalListingsAgent: 0, rentalPlacements: 0, rentalRevenue: 0, revenuePerPlacement: null,
        inquiriesRental: 0, bookingsFromInquiriesRental: 0, inquiriesBnb: 0, bookingsFromInquiriesBnb: 0,
        longChatsNoBooking: 0, offAppMessages: 0, offAppReports: 0, revenueBnb: 0, revenueRental: 0,
      };
      months.set(month, m);
    }
    return m;
  };

  // New rental listings, owner vs agent.
  for (const l of listings.rows) {
    const month = monthOf(l.created_at);
    if (!month || kindOf(l) !== 'rental') continue;
    if (l.host_type === 'agent') row(month).rentalListingsAgent += 1;
    else row(month).rentalListingsOwner += 1;
  }

  // Placements and revenue, from the fee snapshots.
  const paidBy = new Map<string, BookingRow[]>(); // listing:guest -> paid bookings
  for (const b of bookings.rows) {
    if (!PAID.has(b.payment_status ?? '') || !b.listing_id) continue;
    const kind = kindOf(listingById.get(b.listing_id));
    const month = monthOf(b.created_at)!;
    const m = row(month);
    if (b.fee_rule_id != null) {
      if (kind === 'rental') m.revenueRental += net(b);
      else m.revenueBnb += net(b);
    }
    if (kind === 'rental' && b.payment_status !== 'refunded') {
      m.rentalPlacements += 1;
      m.rentalRevenue += b.fee_rule_id != null ? net(b) : 0;
    }
    const key = `${b.listing_id}:${b.guest_profile_id}`;
    paidBy.set(key, [...(paidBy.get(key) ?? []), b]);
  }

  // Inquiry threads: one per listing and guest; converted if that guest paid for that listing after it started.
  type Thread = { listing: string; guest: string | null; first: string; count: number };
  const threads = new Map<string, Thread>();
  for (const msg of messages.rows) {
    if (!msg.listing_id) continue;
    const owner = listingById.get(msg.listing_id)?.owner_profile_id ?? null;
    const guest = msg.sender_profile_id !== owner ? msg.sender_profile_id : msg.recipient_profile_id;
    const key = msg.thread_key ?? `${msg.listing_id}:${guest}`;
    const t = threads.get(key) ?? { listing: msg.listing_id, guest, first: msg.sent_at, count: 0 };
    t.count += 1;
    threads.set(key, t);
    if (msg.body && msg.sender_profile_id !== null && asksForOffAppPayment(msg.body)) row(monthOf(msg.sent_at)!).offAppMessages += 1;
  }
  for (const t of threads.values()) {
    const m = row(monthOf(t.first)!);
    const kind = kindOf(listingById.get(t.listing));
    const booked = (paidBy.get(`${t.listing}:${t.guest}`) ?? []).some((b) => Date.parse(b.created_at) >= Date.parse(t.first) - 86_400_000);
    if (kind === 'rental') {
      m.inquiriesRental += 1;
      if (booked) m.bookingsFromInquiriesRental += 1;
    } else {
      m.inquiriesBnb += 1;
      if (booked) m.bookingsFromInquiriesBnb += 1;
    }
    // Leakage signal: a real conversation (5+ messages) that never became a booking.
    if (t.count >= 5 && !booked) m.longChatsNoBooking += 1;
  }
  for (const r of reports.rows) row(monthOf(r.created_at)!).offAppReports += 1;

  for (const m of months.values()) m.revenuePerPlacement = m.rentalPlacements ? Math.round(m.rentalRevenue / m.rentalPlacements) : null;

  // Retention: rental Spacers whose first rental listing is 90+ days old, still with a live listing.
  const firstRental = new Map<string, number>();
  for (const l of listings.rows) {
    if (!l.owner_profile_id || kindOf(l) !== 'rental' || !l.created_at) continue;
    const at = Date.parse(l.created_at);
    firstRental.set(l.owner_profile_id, Math.min(firstRental.get(l.owner_profile_id) ?? at, at));
  }
  const cohort = [...firstRental.entries()].filter(([, at]) => Date.now() - at >= 90 * 86_400_000).map(([id]) => id);
  const live = new Set(listings.rows.filter((l) => !l.is_paused && l.owner_profile_id).map((l) => l.owner_profile_id as string));
  const active = cohort.filter((id) => live.has(id)).length;

  const all = [...months.values()].sort((a, b) => b.month.localeCompare(a.month));
  const sum = (pick: (m: MonthMetrics) => number) => all.reduce((t, m) => t + pick(m), 0);
  const revenueBnb = sum((m) => m.revenueBnb);
  const revenueRental = sum((m) => m.revenueRental);
  const ratio = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
  return {
    months: all,
    retention: { cohort: cohort.length, active, rate: ratio(active, cohort.length) },
    totals: {
      revenueBnb,
      revenueRental,
      rentalShare: ratio(revenueRental, revenueBnb + revenueRental),
      conversionRental: ratio(sum((m) => m.bookingsFromInquiriesRental), sum((m) => m.inquiriesRental)),
      conversionBnb: ratio(sum((m) => m.bookingsFromInquiriesBnb), sum((m) => m.inquiriesBnb)),
    },
    errors,
  };
}

const COLUMNS: (keyof MonthMetrics)[] = [
  'month', 'rentalListingsOwner', 'rentalListingsAgent', 'rentalPlacements', 'rentalRevenue', 'revenuePerPlacement',
  'inquiriesRental', 'bookingsFromInquiriesRental', 'inquiriesBnb', 'bookingsFromInquiriesBnb',
  'longChatsNoBooking', 'offAppMessages', 'offAppReports', 'revenueBnb', 'revenueRental',
];

export function testMetricsCsv(metrics: TestMetrics) {
  const lines = [COLUMNS.join(',')];
  for (const m of metrics.months) lines.push(COLUMNS.map((c) => (m[c] == null ? '' : String(m[c]))).join(','));
  lines.push('');
  lines.push('summary,value');
  lines.push(`rental_spacers_90d_cohort,${metrics.retention.cohort}`);
  lines.push(`rental_spacers_still_active,${metrics.retention.active}`);
  lines.push(`rental_spacer_retention_pct,${metrics.retention.rate ?? ''}`);
  lines.push(`revenue_share_rental_pct,${metrics.totals.rentalShare ?? ''}`);
  lines.push(`conversion_rental_pct,${metrics.totals.conversionRental ?? ''}`);
  lines.push(`conversion_bnb_pct,${metrics.totals.conversionBnb ?? ''}`);
  return lines.join('\n') + '\n';
}
