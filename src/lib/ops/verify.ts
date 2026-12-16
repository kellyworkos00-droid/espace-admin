import 'server-only';

import { signedUrls } from '@/lib/queries';
import { rpc } from '@/lib/supabase';

import type { VerificationDetail } from './data';

export const IMAGE_TTL_SECONDS = 300;

export type IdImage = { slot: 'front' | 'back' | 'selfie' | 'selfie2' | 'front_original' | 'back_original'; label: string; url: string | null; expiresAt: number };

/**
 * 5-minute signed URLs for one submission's photos, from its own private
 * bucket, with every view logged (id_document_views via admin_log_id_view).
 */
export async function signIdImages(v: Pick<VerificationDetail, 'id' | 'bucket' | 'id_type' | 'front_path' | 'back_path' | 'selfie_path' | 'selfie_path_2'>, actor: string): Promise<IdImage[]> {
  const slots: { slot: IdImage['slot']; label: string; path: string | null }[] = [
    { slot: 'front', label: 'ID front', path: v.front_path },
    { slot: 'back', label: 'ID back', path: v.back_path },
    { slot: 'selfie', label: 'Selfie · open', path: v.selfie_path },
    { slot: 'selfie2', label: 'Selfie · blink', path: v.selfie_path_2 },
  ];
  const wanted = slots.filter((s) => v.id_type !== 'passport' || s.slot !== 'back');
  const links = await signedUrls(v.bucket, wanted.map((s) => s.path), IMAGE_TTL_SECONDS);
  const expiresAt = Date.now() + IMAGE_TTL_SECONDS * 1000;
  const images = wanted.map((s) => ({ slot: s.slot, label: s.label, url: s.path ? links.get(s.path) ?? null : null, expiresAt }));
  await Promise.all(images.filter((i) => i.url).map((i) => rpc('admin_log_id_view', { p_id: v.id, p_slot: i.slot, p_actor: actor })));
  return images;
}

/**
 * ID scanner v2: the ORIGINAL (uncropped) photos, signed only when a reviewer
 * opens "Original photo", and each view logged like every other.
 */
export async function signOriginals(v: Pick<VerificationDetail, 'id' | 'bucket'>, paths: { front: string | null; back: string | null }, actor: string): Promise<IdImage[]> {
  const wanted = [
    { slot: 'front_original' as const, label: 'ID front · original photo', path: paths.front },
    { slot: 'back_original' as const, label: 'ID back · original photo', path: paths.back },
  ].filter((s) => s.path);
  if (!wanted.length) return [];
  const links = await signedUrls(v.bucket, wanted.map((s) => s.path), IMAGE_TTL_SECONDS);
  const expiresAt = Date.now() + IMAGE_TTL_SECONDS * 1000;
  const images = wanted.map((s) => ({ slot: s.slot, label: s.label, url: s.path ? links.get(s.path) ?? null : null, expiresAt }));
  await Promise.all(images.filter((i) => i.url).map((i) => rpc('admin_log_id_view', { p_id: v.id, p_slot: i.slot, p_actor: actor })));
  return images;
}

/** The six checks, in the spec's words. Keys are the database's. */
export const CHECKS = [
  { key: 'name', label: 'Name' },
  { key: 'number', label: 'Number' },
  { key: 'face', label: 'Face' },
  { key: 'not_expired', label: 'Not expired' },
  { key: 'not_edited', label: 'No edits' },
  { key: 'live_selfie', label: 'Live selfie' },
] as const;

/** One-tap reject reasons (redesign §3.2), each with the message the person reads. */
export const REJECTS = [
  { code: 'blurry', label: 'Blurry', message: 'Your ID photo was blurry.' },
  { code: 'glare', label: 'Glare', message: 'There was glare covering part of your ID.' },
  { code: 'cut_off', label: 'Cut off', message: 'Part of your ID was outside the photo.' },
  { code: 'name_mismatch', label: 'Name doesn’t match', message: 'The name you typed doesn’t match your ID.' },
  { code: 'face_mismatch', label: 'Face doesn’t match', message: 'The selfie doesn’t look like the ID photo.' },
  { code: 'expired', label: 'Expired', message: 'This document has expired.' },
  { code: 'suspected_fake', label: 'Suspected fake', message: 'We couldn’t verify this document. Please contact support.' },
] as const;
