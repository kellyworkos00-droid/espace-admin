/**
 * Formatting for the ops console. Money is always "KES 52,500" (tabular
 * numbers in the UI); signs only where they help (+52,500 / −137).
 * Pure functions: tested in tests/characterization/ops-format.test.ts.
 */

const group = (n: number) => Math.abs(Math.round(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** "KES 52,500". */
export function kes(n: number | null | undefined): string {
  const v = Number(n ?? 0);
  return `${v < 0 ? '−' : ''}KES ${group(v)}`;
}

/** "52,500" without the currency, for tables that say KES in the header. */
export function num(n: number | null | undefined): string {
  const v = Number(n ?? 0);
  return `${v < 0 ? '−' : ''}${group(v)}`;
}

/** "+52,500" / "−137" / "0". */
export function signed(n: number | null | undefined): string {
  const v = Number(n ?? 0);
  if (v === 0) return '0';
  return `${v > 0 ? '+' : '−'}${group(v)}`;
}

/** Percentage change vs the previous period, or null when there is no base. */
export function change(value: number, prev: number): number | null {
  if (!prev) return value ? null : 0;
  return Math.round(((value - prev) / Math.abs(prev)) * 100);
}

/** "2 h", "11 d", "40 m", "now". */
export function age(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '—';
  const s = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)} m`;
  if (s < 86400) return `${Math.floor(s / 3600)} h`;
  return `${Math.floor(s / 86400)} d`;
}

/** "1 h 12 m" until a moment (or "now" when past). */
export function until(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '—';
  const s = Math.floor((new Date(iso).getTime() - now) / 1000);
  if (s <= 0) return 'now';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h >= 24) return `${Math.floor(h / 24)} d ${h % 24} h`;
  return h ? `${h} h ${m} m` : `${m} m`;
}

/** Wait-time tone for queues: amber over 24 h, red over 3 days. */
export function waitTone(iso: string | null | undefined, now = Date.now()): 'grey' | 'amber' | 'red' {
  if (!iso) return 'grey';
  const h = (now - new Date(iso).getTime()) / 3_600_000;
  if (h > 72) return 'red';
  if (h > 24) return 'amber';
  return 'grey';
}

/** Nairobi time "20:14" or, for older days, "3 Dec". */
export function clock(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return '—';
  const d = new Date(iso);
  const sameDay = Math.abs(now - d.getTime()) < 20 * 3600 * 1000;
  return new Intl.DateTimeFormat('en-GB', sameDay
    ? { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Nairobi' }
    : { day: 'numeric', month: 'short', timeZone: 'Africa/Nairobi' }).format(d);
}

/** "Good morning" / "Good afternoon" / "Good evening", Nairobi time. */
export function greeting(now = new Date()): string {
  const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Africa/Nairobi' }).format(now));
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

/** "KW" from "Kelly Wanjiru". */
export function initials(name: string | null | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '··';
  return ((parts[0][0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

/** "Kelly W." */
export function shortName(name: string | null | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'Someone';
  return parts.length > 1 ? `${parts[0]} ${parts[1][0]}.` : parts[0];
}

/** Role labels the console shows. */
export const ROLE_LABELS: Record<string, string> = {
  agent: 'Agent',
  landlord: 'Landlord',
  property_manager: 'Property manager',
  bnb_host: 'BnB host',
  lister: 'Spacer',
  renter: 'Renter',
};

export function roleLabel(role: string | null | undefined): string {
  return ROLE_LABELS[role ?? ''] ?? (role ? role[0].toUpperCase() + role.slice(1).replace(/_/g, ' ') : 'Member');
}
