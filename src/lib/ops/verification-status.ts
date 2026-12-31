/**
 * Verification, in the console (31 Dec 2026). The stored values stay
 * none | pending | approved | rejected (profiles.verification_status, set only by
 * the database). These are the words the console shows for them -- one place.
 */

export type VerificationValue = 'none' | 'pending' | 'approved' | 'rejected';

export const VERIFICATION_LABEL: Record<VerificationValue, string> = {
  none: 'Not started',
  pending: 'Waiting',
  approved: 'Verified',
  rejected: 'Not approved',
};

export const VERIFICATION_TONE: Record<VerificationValue, 'grey' | 'amber' | 'green' | 'red'> = {
  none: 'grey',
  pending: 'amber',
  approved: 'green',
  rejected: 'red',
};

/** Anything unexpected is shown as Not started -- never as Verified. */
export function toVerificationValue(value: string | null | undefined): VerificationValue {
  return value === 'pending' || value === 'approved' || value === 'rejected' ? value : 'none';
}

export const verificationLabel = (value: string | null | undefined) => VERIFICATION_LABEL[toVerificationValue(value)];
export const verificationTone = (value: string | null | undefined) => VERIFICATION_TONE[toVerificationValue(value)];

/** What idv_stuck() returns. */
export type StuckRow = { kind: 'no_queue_item' | 'missing_files' | 'overdue'; user_id: string; name: string | null; verification_id: string | null; since: string | null; detail: string };

export const STUCK_KIND: Record<StuckRow['kind'], string> = {
  no_queue_item: 'Waiting, but nothing in the queue',
  missing_files: 'Submission missing photos',
  overdue: 'Waiting over 48 h',
};

/** SLA tone for the Waiting tab: grey < 24 h, amber 24-48 h, red > 48 h. */
export function waitingTone(submittedAt: string | null | undefined, now = Date.now()): 'grey' | 'amber' | 'red' {
  if (!submittedAt) return 'grey';
  const hours = (now - Date.parse(submittedAt)) / 3_600_000;
  return hours > 48 ? 'red' : hours >= 24 ? 'amber' : 'grey';
}

/** The review time the app promises ("Usually within {time}"). Short and plain. */
export function readReviewTime(raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const value = raw.trim().replace(/\s+/g, ' ');
  if (value.length < 2 || value.length > 30) return { ok: false, error: 'Write it as the app will say it, for example "24 hours" or "2 days".' };
  if (!/^[0-9a-zA-Z –-]+$/.test(value)) return { ok: false, error: 'Use only words and numbers, for example "24 hours".' };
  return { ok: true, value };
}
