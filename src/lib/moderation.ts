import { sb } from '@/lib/supabase';

/**
 * Every moderation action in the console records a structured decision in
 * public.moderation_decisions: what was decided, about what, and WHY, from a
 * fixed list. Daily admin work becomes the labels a scam model learns from
 * later. Free text alone teaches nothing.
 */

export const REASON_CODES = [
  { value: 'fake_listing', label: 'Fake listing' },
  { value: 'stolen_photos', label: 'Stolen photos' },
  { value: 'wrong_location', label: 'Wrong location' },
  { value: 'price_bait', label: 'Price bait' },
  { value: 'off_platform_payment', label: 'Asked for payment outside E-Space' },
  { value: 'duplicate', label: 'Duplicate' },
  { value: 'inappropriate', label: 'Inappropriate' },
  { value: 'identity_mismatch', label: 'Identity does not match' },
  { value: 'verified_ok', label: 'Checked: all correct' },
  { value: 'owner_request', label: 'The Spacer asked' },
  { value: 'other', label: 'Other (write a note)' },
] as const;

export type ReasonCode = (typeof REASON_CODES)[number]['value'];
export type Decision = 'approved' | 'rejected' | 'removed' | 'warned' | 'banned' | 'no_action' | 'paused' | 'restored';
export type SubjectType = 'listing' | 'user' | 'message' | 'photo' | 'payment' | 'report' | 'verification';

export function reasonFrom(formData: FormData): { code: ReasonCode; notes: string | null } | null {
  const code = String(formData.get('reasonCode') ?? '') as ReasonCode;
  if (!REASON_CODES.some((r) => r.value === code)) return null;
  const notes = String(formData.get('reasonNote') ?? '').trim() || null;
  if (code === 'other' && !notes) return null;
  return { code, notes };
}

export async function recordDecision(input: { subjectType: SubjectType; subjectId: string; decision: Decision; code: ReasonCode; notes?: string | null }) {
  return sb('moderation_decisions', {
    method: 'POST',
    body: {
      subject_type: input.subjectType,
      subject_id: input.subjectId,
      decision: input.decision,
      reason_code: input.code,
      notes: input.notes ?? null,
      decided_by: 'console-admin',
    },
  });
}
