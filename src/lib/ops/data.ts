import 'server-only';

import { unstable_cache } from 'next/cache';

import { rpc, sb } from '@/lib/supabase';

/**
 * Server-side reads for the console: one database function per page
 * (supabase/migrations/202612090900_ops_console.sql in the app repo).
 * KPIs are cached for 60 s; queues are read fresh (they also update live).
 */

export type Series = number[];
export type Kpi = { value: number; prev?: number; series?: Series; bookings?: number };

export type OpsToday = {
  range_days: number;
  from: string;
  action: {
    verifications: { waiting: number; oldest_at: string | null; oldest_id: string | null };
    refund: { refund_id: string; issue_id: string | null; booking_id: string; amount_kes: number; ends_at: string | null; status: string; label: string } | null;
    payouts: { count: number; total_kes: number };
    withdraw: WithdrawAvailable;
  };
  kpis: { gmv: Kpi; net: Kpi; escrow: Kpi; moveins: Kpi };
  revenue_series: { day: string; rentals: number; stays: number; commercial: number; net: number }[];
  funnel: { analytics_enabled: boolean; searches: number; views: number; checkout: number; paid: number; moved_in: number; internal_only: boolean };
  areas: { area: string; searches: number; homes: number }[];
  money_health: { problem: string; ref: string; detail: string }[];
};

export type WithdrawAvailable = { platform_kes: number; reserved_kes: number; available_kes: number };

async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<{ data: T | null; error: string | null }> {
  return rpc<T>(fn, args);
}

export const opsToday = (days: number) =>
  unstable_cache(async () => call<OpsToday>('ops_today', { p_days: days }), ['ops_today', String(days)], { revalidate: 60, tags: ['ops-kpis'] })();

export const opsFinance = (days: number) =>
  unstable_cache(async () => call<OpsFinance>('ops_finance', { p_days: days }), ['ops_finance', String(days)], { revalidate: 60, tags: ['ops-kpis'] })();

export const opsCounts = () => call<OpsCounts>('ops_counts');
export const opsActivity = (limit = 12) => call<ActivityItem[]>('ops_activity_feed', { p_limit: limit });
export const opsVerificationQueue = (status: string) => call<VerificationQueue>('ops_verification_queue', { p_status: status });
export const opsVerificationDetail = (id: string) => call<VerificationDetail>('ops_verification_detail', { p_id: id });
/** ID scanner v2: what the phone read (numbers masked), MRZ checks, flags. Null for older submissions. */
export const opsVerificationOcr = (id: string) => call<VerificationOcr | null>('ops_verification_ocr', { p_id: id });
export const opsListingFlags = (tab: string) => call<ListingFlags>('ops_listing_flags', { p_tab: tab });
export const opsListingPhotos = (listing: string) => call<ListingPhoto[]>('ops_listing_photos', { p_listing: listing });
export const opsIssueList = (tab: string) => call<IssueList>('ops_issue_list', { p_tab: tab });
export const opsIssueDetail = (refund: string | null, issue: string | null) => call<IssueDetail>('ops_issue_detail', { p_refund: refund, p_issue: issue });
export const opsLedger = (q: string | null, limit: number, offset: number) => call<LedgerPage>('ops_ledger', { p_q: q, p_limit: limit, p_offset: offset });
export const opsLedgerTxn = (txn: string) => call<LedgerTxn>('ops_ledger_txn', { p_txn: txn });
export const opsPayoutQueue = (tab: string) => call<PayoutQueue>('ops_payout_queue', { p_tab: tab });
export const opsPayoutDetail = (source: string, id: string) => call<Record<string, unknown>>('ops_payout_detail', { p_source: source, p_id: id });
export const opsSearch = (q: string) => call<SearchResult>('ops_search', { p_q: q, p_limit: 6 });
export const opsWithdrawAvailable = () => call<WithdrawAvailable>('ops_withdraw_available');

// Fee model v2 (10% service fee, agents earn half): read-only views for Settings -> Fees,
// Finance -> Rewards and the ledger drawer. Writes go through RPCs that audit themselves.
export const opsFeeRulesV2 = () => call<FeeRuleV2[]>('ops_fee_rules_v2');
export const opsRewardsReport = () => call<RewardsReport>('ops_rewards_report');
export const opsBookingSplit = (booking: string) => call<BookingSplit>('ops_booking_split', { p_booking: booking });

export type FeeRuleV2 = {
  id: number;
  category: 'short_stay' | 'rental' | 'commercial';
  spacer_kind: string;
  payer_fee_bps: number;
  payer_fee_base: string;
  payer_fee_cap_kes: number | null;
  host_fee_bps: number;
  reward_share_bps: number;
  reward_requires_verification: boolean;
  reward_requires_earb: boolean;
  provider_fee_bps: number;
  provider_fee_bearer: 'platform' | 'split' | 'payer';
  vat_bps: number;
  valid_from: string;
  valid_to: string | null;
  created_by: string | null;
  state: 'active' | 'scheduled' | 'ended';
  bookings: number;
};

export type RewardsReport = {
  totals: { paid_kes: number; to_send_kes: number; pending_kes: number; expiring_soon_kes: number; expired_kes: number };
  platform: { service_and_host_fees_kes: number; rewards_kes: number; expired_rewards_kept_kes: number; provider_fees_kes: number; net_kes: number };
  by_agent: { agent_id: string; name: string | null; id_status: string | null; paid_kes: number; to_send_kes: number; pending_kes: number; expired_kes: number; move_ins: number }[];
  by_month: { month: string; paid_kes: number; to_send_kes: number; pending_kes: number; expired_kes: number; move_ins: number }[];
  to_send: { id: string; agent_id: string; name: string | null; amount_kes: number; booking_id: string; since: string }[];
};

export type BookingSplit = {
  fee_model_version: 'v1' | 'v2';
  spacer_kind: string | null;
  snapshot: {
    payer_total_kes: number;
    lines: { key: string; label: string; amount_kes: number }[];
    split: { spacer_payout_kes: number; agent_reward_kes: number; reward_status: string; platform_gross_kes: number; provider_fee_kes: number; platform_net_kes: number; reward_in_escrow?: boolean };
  } | null;
  legacy: { service_fee_kes: number | null; host_fee_kes: number | null; host_payout_kes: number | null; platform_revenue_kes: number | null; deposit_kes: number | null };
  reward: { status: string; amount_kes: number; agent_id: string; in_escrow: boolean } | null;
  provider_cost_kes: number | null;
};

/** Every console write goes through here or an RPC that writes admin_audit_log itself. */
export async function audit(actor: string, action: string, detail: Record<string, unknown>) {
  await sb('admin_audit_log', { method: 'POST', body: { actor, action, detail } });
}

export type OpsCounts = {
  verifications: number;
  verifications_oldest_at: string | null;
  listings_review: number;
  issues: number;
  support: number;
  payouts: number;
};

export type ActivityItem = { kind: 'payment' | 'listing' | 'verification' | 'payout'; at: string; amount_kes: number | null; text: string; ref: string };

export type VerificationQueue = {
  counts: { submitted: number; verified: number; rejected: number };
  avg_review_seconds: number | null;
  rows: { id: string; user_id: string; name: string | null; id_type: string; attempt: number; status: string; submitted_at: string | null; decided_at: string | null; role: string | null }[];
};

export type VerificationDetail = {
  id: string;
  user_id: string;
  id_type: string;
  status: string;
  full_name: string | null;
  ocr_name: string | null;
  id_number_masked: string;
  ocr_number_masked: string;
  number_matches: boolean;
  name_matches: boolean;
  bucket: string;
  front_path: string | null;
  back_path: string | null;
  selfie_path: string | null;
  selfie_path_2: string | null;
  attempt: number;
  client_quality: Record<string, unknown> | null;
  submitted_at: string | null;
  source: string | null;
  reject_reason_code: string | null;
  profile: { name: string | null; role: string | null; joined: string | null; phone: string | null; email: string | null; is_internal: boolean | null };
  listings: number;
  previous: { id: string; status: string; reason: string | null; at: string | null }[];
  duplicate: { id: string; name: string | null; status: string }[] | null;
};

export type OcrField = { value?: string | null; confidence: number } | null;
export type VerificationOcr = {
  scanner: string;
  card_kind: 'maisha_front' | 'id2_front' | 'id_back' | 'passport' | null;
  fields: Partial<Record<'surname' | 'givenNames' | 'fullName' | 'idNumber' | 'birth' | 'sex' | 'expiry' | 'serialNumber', OcrField>>;
  mrz: { kind: 'TD1' | 'TD3'; valid: boolean; checks: Record<string, boolean>; issuer: string | null } | null;
  cross: { number?: boolean | null; birth?: boolean | null; name?: 'match' | 'partial' | 'mismatch' | null };
  typed: { name?: 'match' | 'partial' | 'mismatch'; name_score?: number; number?: boolean | null };
  expired: boolean;
  suspected_tamper: boolean;
  needs_manual_check: boolean;
  quality: { front?: Record<string, unknown> | null; back?: Record<string, unknown> | null };
  attempts: { front?: number; back?: number };
  outline: { front?: string; back?: string | null };
  has_originals: boolean;
  front_original_path: string | null;
  back_original_path: string | null;
  duplicate_of: string[];
  values_wiped: boolean;
  at: string;
};

export type ListingFlagRow = {
  listing_id: string;
  title: string;
  kind: 'location' | 'photo' | 'duplicate' | 'reported';
  km: number | null;
  detail: Record<string, unknown>;
  price_label: string;
  owner: { id: string; name: string | null; kind: string | null };
  quality: number | null;
  published_at: string;
  status: string;
};
export type ListingFlags = { counts: Record<'all' | 'location' | 'photo' | 'duplicate' | 'reported', number>; rows: ListingFlagRow[] };
export type ListingPhoto = { id: number; url: string; distance_m: number | null; has_gps: boolean };

export type IssueRow = {
  key: string;
  refund_id: string | null;
  issue_id: string | null;
  booking_id: string;
  tenant: string;
  listing: string | null;
  reason: string | null;
  amount_kes: number | null;
  ends_at: string | null;
  refund_status: string | null;
  issue_status: string | null;
};
export type IssueList = { counts: Record<'window' | 'hold' | 'issues' | 'refunded', number>; rows: IssueRow[] };
export type IssueDetail = {
  refund: Record<string, unknown> | null;
  issue: Record<string, unknown> | null;
  booking: { id: string; short: string; category: string; paid_at: string | null; move_in: string | null; money_state: string | null; payment_status: string | null; total_kes: number | null; payer_phone_masked: string | null; escrow_balance: number } | null;
  listing: { id: string; title: string; bookings: number; upheld_issues: number; photos: number; photos_near_pin: number } | null;
  tenant: { id: string; name: string | null } | null;
  spacer: { id: string; name: string | null; kind: string | null } | null;
  payment_settled: boolean;
  refund_math: Record<string, number | string | boolean> | null;
};

export type OpsFinance = {
  range_days: number;
  revenue: number;
  revenue_prev: number;
  provider_fees: number;
  net: number;
  net_prev: number;
  escrow_kes: number;
  escrow_bookings: number;
  withdraw: WithdrawAvailable;
  by_category: Record<string, number>;
  daily: { day: string; net: number; fees: number }[];
  reconciliation: { pay_ins: number; pay_ins_matched: number; payouts: number; payouts_matched: number; ledger_unbalanced: number; money_health: { problem: string; ref: string; detail: string }[]; checked_at: string };
};

export type LedgerRow = { id: number; amount: number; created_at: string; booking_id: string | null; txn_id: string; type: string; reference: string | null; provider_ref: string | null; owner_type: string; owner_id: string | null; owner_name: string | null; listing: string | null };
export type LedgerPage = { total: number; rows: LedgerRow[] };
export type LedgerTxn = { txn: { id: string; type: string; reference: string | null; provider_ref: string | null; created_by: string | null; created_at: string }; sum: number; lines: { account: string; owner: string | null; amount: number; booking_id: string | null }[] };

export type PayoutRow = {
  key: string;
  source: 'withdrawal' | 'payout_request';
  id: string;
  amount_kes: number;
  send_to: string | null;
  status: string;
  failure_reason: string | null;
  created_at: string;
  finished_at: string | null;
  spacer: { id: string | null; name: string | null; kind: string | null; id_status: string | null };
  first_payout: boolean;
  number_age_days: number | null;
};
export type PayoutQueue = { counts: Record<'action' | 'processing' | 'paid' | 'failed', number>; rows: PayoutRow[] };

export type SearchResult = {
  people: { id: string; name: string | null; email: string | null; phone: string | null; role: string | null }[];
  bookings: { id: string; short: string; listing: string; payment_status: string; created_at: string }[];
  listings: { id: string; title: string; neighborhood: string | null; status: string }[];
};

// Push v2 (Insights -> Notifications). Read-only RPCs; the two writes (Send test, template
// edits) are server actions on the page that call RPCs and write admin_audit_log.
export type PushOverview = {
  dispatcher_on: boolean;
  delivery_rate_24h: number | null;
  delivery_rate_7d: number | null;
  confirmed_rate_24h: number | null;
  deliveries_24h: number;
  devices_active: number;
  devices_disabled_7d: number;
  devices_no_success_7d: number;
  devices_permission_denied: number;
  reachable_people: number;
  legacy_expo_tokens: number;
  queued_now: number;
  dispatcher_last_run: string | null;
  failures_by_code_24h: Record<string, number>;
  open_rate_by_type_7d: { type: string; sent: number; opened: number; rate: number | null }[];
  latest_failures: { created_at: string; status: string; provider: string; error_code: string | null; error: string | null; type: string | null; profile_id: string; device_model: string | null; manufacturer: string | null }[];
  disabled_devices: { id: string; user_id: string | null; device_model: string | null; manufacturer: string | null; build: string | null; disabled_at: string; disabled_reason: string | null }[];
  runs: { id: number; started_at: string; finished_at: string | null; trigger: string | null; claimed: number; sent: number; failed: number; error: string | null }[];
  homes_switch: boolean | null;
};
export type PushUser = {
  user: { id: string; name: string | null; phone: string | null } | null;
  prefs: Record<string, unknown>;
  devices: { id: string; install_id: string; model: string | null; manufacturer: string | null; build: string | null; permission: string; has_token: boolean; last_seen_at: string; last_success_at: string | null; disabled_at: string | null; disabled_reason: string | null }[];
  legacy_tokens: number;
  last_delivery: string | null;
  notifications: { id: string; created_at: string; type: string | null; channel: string | null; priority: string | null; title: string; status: string | null; skip_reason: string | null; push_status: string | null; opened_at: string | null; delivered_at: string | null; deliveries: { status: string; provider: string; error_code: string | null }[] | null }[];
};
export type HomesRun = { slot: string; dry_run: boolean; at: string; people: number; send: number; results: Record<string, unknown>[] };
export type NotificationTemplate = { key: string; category: string; title: string; body: string; title_v2: string | null; body_v2: string | null; title_sw: string | null; body_sw: string | null; channel: string | null; priority: string | null; image_key: string | null; version: number; updated_by: string | null; updated_at: string };

export const opsPushOverview = () => call<PushOverview>('ops_push_v2_overview');
export const opsPushUser = (user: string) => call<PushUser>('ops_push_v2_user', { p_user: user });
export const opsHomesDryRun = (user: string, slot: string) =>
  call<HomesRun>('homes_near_you_run', { p_slot: slot, p_now: new Date().toISOString(), p_dry_run: true, p_user: user, p_limit: 1, p_offset: 0 });
export const opsNotificationTemplates = () =>
  sb<NotificationTemplate>('notification_templates', { query: 'select=key,category,title,body,title_v2,body_v2,title_sw,body_sw,channel,priority,image_key,version,updated_by,updated_at&order=key' });
