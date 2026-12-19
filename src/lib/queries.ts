import 'server-only';

import { sb } from './supabase';

export type PayoutRow = {
  id: string;
  profile_id: string | null;
  amount_kes: number;
  status: string;
  payout_method: string;
  reference_note: string | null;
  created_at: string;
  processed_at: string | null;
  destination_phone?: string | null;
  destination_name?: string | null;
  failure_reason?: string | null;
  /** Set when a payout was reviewed and closed with a written reason (e.g. owner test withdrawals). */
  reconciled_at?: string | null;
  reconciled_reason?: string | null;
};

export type PaymentRow = {
  id: string;
  booking_id: string | null;
  profile_id: string | null;
  amount_kes: number;
  status: string;
  provider: string;
  payer_phone: string | null;
  provider_confirmation_code: string | null;
  econfirm_transaction_id: string | null;
  checkout_request_id: string | null;
  created_at: string;
};

export type BookingRow = {
  /** What E-Space earns on this booking, priced when the booking was made. */
  commission_kes?: number | null;
  /** The rate that produced it, kept so an old figure can still be explained. */
  commission_rate?: number | null;
  commission_status?: 'pending' | 'collected' | 'waived' | null;
  commission_collected_at?: string | null;
  id: string;
  listing_id: string | null;
  guest_profile_id: string | null;
  host_profile_id: string | null;
  status: string;
  payment_status: string | null;
  request_status: string | null;
  amount_kes: number | null;
  check_in_date: string | null;
  check_out_date: string | null;
  /** What the app actually writes; the check_* pair exists but is left null. */
  move_in_date?: string | null;
  checkout_date?: string | null;
  created_at: string;
  refund_status?: 'none' | 'pending' | 'issued' | null;
  /** What the listing's cancellation policy said was owed, at cancellation. */
  refund_amount_kes?: number | null;
  /** Set when a refund is queued for a reason other than a cancellation, e.g. short_stay_deposit. */
  refund_reason?: string | null;
  deposit_kes?: number | null;
  cancelled_by?: 'tenant' | 'host' | null;
  cancelled_at?: string | null;
  host_declined_reason?: string | null;
  /** The fee snapshot, written once when the booking is made (compute_fees). */
  fee_rule_id?: number | null;
  host_fee_bps?: number | null;
  guest_fee_bps?: number | null;
  fee_base_amount?: number | null;
  service_fee_amount?: number | null;
  host_fee_amount?: number | null;
  host_payout_amount?: number | null;
  platform_revenue_amount?: number | null;
  /** What record_cancellation decided. Null until then. */
  refund_rent_amount?: number | null;
  service_fee_refunded_amount?: number | null;
  host_fee_reversed_amount?: number | null;
  deposit_refunded_amount?: number | null;
  refund_settled_at?: string | null;
  /** What is actually sent: the refund, less eConfirm's fee (it keeps it on every refund). */
  refund_cash_kes?: number | null;
  confirmed_at?: string | null;
};

export type ListingRow = {
  id: string;
  owner_profile_id: string | null;
  title: string;
  neighborhood: string | null;
  county: string | null;
  monthly_rent_kes: number | null;
  nightly_rate_kes: number | null;
  verified: boolean | null;
  /** 'long_stay' | 'short_stay'. Decides whether a home leaves the feed when let. */
  stay_type?: string | null;
  is_paused?: boolean | null;
  is_booked?: boolean | null;
  created_at?: string | null;
  /** Set when somebody here checked the photos. Shown in the app as "Photos verified". */
  photos_verified_at?: string | null;
};

export type ProfileRow = {
  id: string;
  full_name: string | null;
  email: string | null;
  role: string | null;
  verified: boolean | null;
  host_type?: string | null;
  created_at?: string | null;
  phone?: string | null;
  phone_verified?: boolean | null;
  payout_phone?: string | null;
  payout_name?: string | null;
  profile_image_uri?: string | null;
  is_internal?: boolean | null;
  id_status?: string | null;
  /**
   * The single source of truth (app repo migration 202612201000): none | pending |
   * approved | rejected, set by the database from the reviewer's decision. The app
   * cannot write it. verified / id_status / kyc_status are kept in step with it.
   */
  verification_status?: string | null;
  verified_at?: string | null;
};

export type VerificationRow = {
  id: string;
  profile_id: string;
  legal_name: string;
  doc_type: string;
  doc_number: string | null;
  front_url: string | null;
  back_url: string | null;
  selfie_url: string | null;
  status: string;
  reviewer_note: string | null;
  submitted_at: string;
  reviewed_at: string | null;
  attempt_count?: number | null;
};

/** Review queue, oldest first: the longest wait is dealt with first. */
export async function getVerifications(status?: string) {
  const filter = status && status !== 'all' ? `&status=eq.${status}` : '';
  return sb<VerificationRow>('verification_requests', {
    query: `select=*&order=submitted_at.asc&limit=200${filter}`,
  });
}

export type ConsentRow = {
  profile_id: string;
  policy_version: string;
  granted_at: string;
  withdrawn_at: string | null;
  platform: string | null;
};

/** The DPA consent records, newest first. Readable only with the service key. */
export async function getConsents() {
  return sb<ConsentRow>('verification_consents', {
    query:
      'select=profile_id,policy_version,granted_at,withdrawn_at,platform&order=granted_at.desc&limit=500',
  });
}

/**
 * Short-lived links to objects in a private bucket, keyed by path.
 *
 * Minted here, on the server, with the service key in a header. The old links
 * put the key itself in the URL (`?apikey=...`), which sent it to the browser
 * inside the page HTML: with the service key set, that was the master key to
 * the whole database sitting in every reviewer's history. They also did not
 * work: storage answered 400 to them. A signed link carries only a token for
 * one object, and expires.
 *
 * Empty without the service key, because the app's key is not allowed to read
 * these buckets, deliberately. The caller says so on screen.
 */
export async function signedUrls(
  bucket: string,
  paths: (string | null | undefined)[],
  expiresIn = 1800
): Promise<Map<string, string>> {
  const links = new Map<string, string>();
  const base = process.env.SUPABASE_URL ?? '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  const unique = [...new Set(paths.filter((path): path is string => Boolean(path)))];
  if (!base || !key || unique.length === 0) return links;

  try {
    const response = await fetch(`${base}/storage/v1/object/sign/${bucket}`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiresIn, paths: unique }),
      cache: 'no-store',
    });
    if (!response.ok) return links;

    const rows = (await response.json()) as {
      path?: string | null;
      signedURL?: string | null;
      error?: string | null;
    }[];
    rows.forEach((row, index) => {
      const path = row.path ?? unique[index];
      if (path && row.signedURL) links.set(path, `${base}/storage/v1${row.signedURL}`);
    });
  } catch {
    // An empty map reads as "no image" on screen, which is the truth.
  }
  return links;
}

export type SupportTicketRow = {
  id: string;
  profile_id: string | null;
  contact_phone: string | null;
  contact_email: string | null;
  issues: string[] | null;
  description: string | null;
  screenshot_paths: string[] | null;
  app_version: string | null;
  platform: string | null;
  status: string;
  admin_note: string | null;
  created_at: string;
  resolved_at: string | null;
};

/**
 * Help and support reports from the app.
 *
 * Oldest first within the open queue, for the same reason as payouts: somebody
 * who wrote in on Monday has been waiting longer than somebody who wrote this
 * morning, and newest-first quietly punishes patience.
 */
export async function getSupportTickets(status?: string) {
  const filter = status && status !== 'all' ? `&status=eq.${status}` : '';
  const order = status === 'resolved' || status === 'closed' ? 'desc' : 'asc';

  return sb<SupportTicketRow>('support_tickets', {
    query: `select=*&order=created_at.${order}&limit=200${filter}`,
  });
}

/**
 * The payout queue.
 *
 * Oldest first: a host who requested three days ago has waited longer than one
 * who requested this morning, and a queue sorted newest-first quietly punishes
 * patience.
 */
export async function getPayouts(status?: string) {
  const filter = status && status !== 'all' ? `&status=eq.${status}` : '';
  return sb<PayoutRow>('payout_requests', {
    query: `select=*&order=created_at.asc&limit=200${filter}`,
  });
}

export async function getPayments(status?: string) {
  const filter = status && status !== 'all' ? `&status=eq.${status}` : '';
  return sb<PaymentRow>('payments', {
    query: `select=*&order=created_at.desc&limit=200${filter}`,
  });
}

export async function getBookings() {
  return sb<BookingRow>('bookings', { query: 'select=*&order=created_at.desc&limit=200' });
}

export async function getListings() {
  return sb<ListingRow>('listings', { query: 'select=*&order=created_at.desc&limit=300' });
}

export async function getProfiles() {
  return sb<ProfileRow>('profiles', { query: 'select=*&order=id.asc&limit=300' });
}

export type MessageRow = {
  id: string;
  thread_key: string | null;
  booking_id: string | null;
  listing_id?: string | null;
  sender_profile_id: string | null;
  recipient_profile_id: string | null;
  body: string | null;
  is_read: boolean | null;
  sent_at: string;
};

export type ReviewRow = {
  id: string;
  listing_id: string | null;
  reviewer_profile_id: string | null;
  booking_id: string | null;
  rating_overall: number | null;
  rating_cleanliness: number | null;
  rating_accuracy: number | null;
  rating_communication: number | null;
  rating_location: number | null;
  rating_value: number | null;
  comment: string | null;
  host_response: string | null;
  host_response_at: string | null;
  created_at: string | null;
};

export type ReportRow = {
  id: string;
  listing_id: string | null;
  reporter_profile_id: string | null;
  reason: string;
  detail: string | null;
  status: string;
  reviewer_note: string | null;
  created_at: string;
  reviewed_at: string | null;
};

/**
 * Reports on listings, newest first.
 *
 * The app's report button used to open an alert and offer the support screen;
 * nothing was written down, so a home reported by eleven people looked exactly
 * like one reported by nobody. Clause 6 of the Terms lets E-Space withhold
 * release on "a credible report of fraud, an unsafe space, or a listing that
 * does not exist" -- a judgement that needs the reports in front of somebody.
 */
export async function getReports() {
  return sb<ReportRow>('listing_reports', {
    query: 'select=*&order=created_at.desc&limit=300',
  });
}

/**
 * Conversations, newest first.
 *
 * The Terms tell a renter that a refund request is reviewed "against the
 * listing and the messages between you". Until now the console could not read
 * a single message, so that promise had no way of being kept -- whoever
 * handled a dispute was deciding on one side's account of it.
 *
 * Ordered ascending within a thread by the screen that renders it; ascending
 * here too so a thread reads top to bottom the way it was written.
 */
export async function getMessages() {
  return sb<MessageRow>('messages', { query: 'select=*&order=sent_at.asc&limit=500' });
}

/**
 * Reviews, for moderation.
 *
 * The Terms say reviews that are bought, self-written or malicious "will be
 * removed". Nothing in the console could see a review, let alone remove one.
 * This at least makes them readable, alongside the booking each claims to come
 * from -- which is what a paid-for review usually fails to have.
 */
export async function getReviews() {
  return sb<ReviewRow>('listing_reviews', { query: 'select=*&order=created_at.desc&limit=300' });
}

/** Everything the overview needs, in one pass. */
export async function getOverview() {
  const [payouts, payments, bookings, listings, profiles] = await Promise.all([
    getPayouts(),
    getPayments(),
    getBookings(),
    getListings(),
    getProfiles(),
  ]);

  const sum = (rows: { amount_kes: number | null }[]) =>
    rows.reduce((total, row) => total + Number(row.amount_kes ?? 0), 0);

  const held = payments.rows.filter((row) => row.status === 'held' || row.status === 'pending');
  const released = payments.rows.filter((row) => row.status === 'released');
  const queuedPayouts = payouts.rows.filter(
    (row) => row.status === 'pending' || row.status === 'processing'
  );

  // A listing with no owner cannot pay anyone: bookings against it record no
  // host, so the escrow has no destination. Surfaced as a headline number
  // because it silently breaks payouts rather than throwing anything.
  const orphanListings = listings.rows.filter((row) => !row.owner_profile_id);
  const orphanBookings = bookings.rows.filter((row) => !row.host_profile_id);
  const unattributedPayments = payments.rows.filter((row) => !row.profile_id);

  return {
    payouts,
    payments,
    bookings,
    listings,
    profiles,
    metrics: {
      heldKes: sum(held),
      heldCount: held.length,
      releasedKes: sum(released),
      queuedPayoutKes: queuedPayouts.reduce((t, r) => t + Number(r.amount_kes ?? 0), 0),
      queuedPayoutCount: queuedPayouts.length,
      listingCount: listings.rows.length,
      bookingCount: bookings.rows.length,
      profileCount: profiles.rows.length,
      unverifiedCount: profiles.rows.filter((row) => !row.verified).length,
      orphanListings: orphanListings.length,
      orphanBookings: orphanBookings.length,
      unattributedPayments: unattributedPayments.length,
    },
    error: payouts.error ?? payments.error ?? bookings.error ?? listings.error ?? profiles.error,
  };
}

export type IdVerificationRow = {
  id: string;
  user_id: string;
  id_type: string;
  status: 'in_progress' | 'uploading' | 'submitted' | 'verified' | 'rejected';
  full_name: string | null;
  id_number: string | null;
  bucket: string;
  front_path: string | null;
  back_path: string | null;
  selfie_path: string | null;
  selfie_path_2: string | null;
  ocr_name: string | null;
  ocr_number: string | null;
  attempt: number;
  client_quality: Record<string, unknown> | null;
  duplicate_of: string[] | null;
  submitted_at: string | null;
  decided_by: string | null;
  decided_at: string | null;
  reject_reason_code: string | null;
  note: string | null;
  source: string;
  created_at: string;
};

/** The ID-check queue (manual review). Submitted ones oldest first; the rest newest. */
export async function getIdVerifications(status = 'submitted') {
  const filter = status && status !== 'all' ? `&status=eq.${status}` : '';
  const order = status === 'submitted' ? 'submitted_at.asc.nullslast' : 'created_at.desc';
  return sb<IdVerificationRow>('id_verifications', { query: `select=*&order=${order}&limit=200${filter}` });
}
