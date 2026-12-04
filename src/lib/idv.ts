/**
 * Shared bits for the ID-verification review room.
 *
 * The reject codes are exactly the ID spec's, each paired with the message the
 * applicant will read, so a reviewer picks by what the person sees next.
 */
export const DOC_LABELS: Record<string, string> = {
  national_id: 'National ID',
  passport: 'Passport',
  driving_licence: 'Driving licence',
  alien_id: 'Alien ID',
};

export const IDV_REJECT_REASONS = [
  { value: 'blurry', label: 'Blurry', message: 'Your ID photo was blurry, so we couldn’t read it.' },
  { value: 'glare', label: 'Glare on the ID', message: 'There was glare covering part of your ID.' },
  { value: 'cut_off', label: 'Cut off', message: 'Part of your ID was outside the photo.' },
  { value: 'wrong_document', label: 'Wrong document', message: 'That document isn’t one we accept.' },
  { value: 'name_mismatch', label: 'Name doesn’t match', message: 'The name you typed doesn’t match your ID.' },
  { value: 'number_mismatch', label: 'Number doesn’t match', message: 'The ID number doesn’t match the photo.' },
  { value: 'face_unclear', label: 'Face unclear', message: 'We couldn’t see your face clearly.' },
  { value: 'face_mismatch', label: 'Face doesn’t match', message: 'The selfie doesn’t look like the ID photo.' },
  { value: 'expired', label: 'Expired', message: 'This document has expired.' },
  { value: 'suspected_fake', label: 'Suspected fake (to support)', message: 'We couldn’t verify this document. Please contact support.' },
] as const;

export type IdvRejectCode = (typeof IDV_REJECT_REASONS)[number]['value'];

export const CHECKLIST = [
  { key: 'name', label: 'Name matches' },
  { key: 'number', label: 'Number matches' },
  { key: 'face', label: 'Face matches' },
  { key: 'not_expired', label: 'Not expired' },
  { key: 'not_edited', label: 'No signs of editing' },
  { key: 'live_selfie', label: 'Live selfie (two frames differ)' },
] as const;

/** Grey under 24 h, amber 24–48 h, red over 48 h. */
export function slaTone(submittedAt: string | null): 'grey' | 'amber' | 'red' {
  if (!submittedAt) return 'grey';
  const hours = (Date.now() - new Date(submittedAt).getTime()) / 3_600_000;
  if (hours > 48) return 'red';
  if (hours >= 24) return 'amber';
  return 'grey';
}

/** Loose compare of OCR vs typed: case/space/punctuation-insensitive. */
export function softMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const norm = (v: string | null | undefined) => (v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return Boolean(norm(a) && norm(a) === norm(b));
}

export function maskNumber(value: string | null | undefined): string {
  const v = (value ?? '').trim();
  if (v.length <= 3) return v || '—';
  return v[0] + '••••••' + v.slice(-1);
}
