import { NextResponse, type NextRequest } from 'next/server';

import { actorOf, opsFor } from '@/lib/ops/auth';
import { opsVerificationDetail, opsVerificationOcr, opsVerificationQueue } from '@/lib/ops/data';
import { CHECKS, REJECTS, signIdImages, signOriginals } from '@/lib/ops/verify';
import { rpc, sb } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

/** GET ?id= : fresh 5-minute signed URLs (each view logged again). &original=1: the scanner's original photos instead. */
export async function GET(request: NextRequest) {
  try {
    const ops = await opsFor(['verifier']);
    const id = request.nextUrl.searchParams.get('id') ?? '';
    const { data } = await opsVerificationDetail(id);
    if (!data) return NextResponse.json({ error: 'not found' }, { status: 404 });
    if (request.nextUrl.searchParams.get('original') === '1') {
      const ocr = (await opsVerificationOcr(id)).data;
      const originals = ocr ? await signOriginals(data, { front: ocr.front_original_path, back: ocr.back_original_path }, actorOf(ops)) : [];
      return NextResponse.json({ originals });
    }
    return NextResponse.json({ images: await signIdImages(data, actorOf(ops)) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'failed' }, { status: 401 });
  }
}

/**
 * POST {id, decision: 'approve'|'reject', reason?, note?, checklist}
 * Sent by the review room only after its 10 s Undo window, so Undo never
 * needs to reverse anything. admin_decide_id_verification writes the
 * moderation decision and the audit row.
 */
export async function POST(request: NextRequest) {
  let ops;
  try {
    ops = await opsFor(['verifier']);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'signed out' }, { status: 401 });
  }
  const body = (await request.json().catch(() => ({}))) as { id?: string; decision?: string; reason?: string; note?: string; checklist?: Record<string, boolean> };
  const id = String(body.id ?? '');
  const decision = body.decision === 'approve' || body.decision === 'reject' ? body.decision : null;
  if (!id || !decision) return NextResponse.json({ error: 'bad request' }, { status: 400 });

  const checklist = Object.fromEntries(CHECKS.map((c) => [c.key, Boolean(body.checklist?.[c.key])]));
  if (decision === 'approve' && !CHECKS.every((c) => checklist[c.key])) {
    return NextResponse.json({ error: 'Tick all 6 checks before approving.' }, { status: 422 });
  }
  const reject = decision === 'reject' ? REJECTS.find((r) => r.code === body.reason) : null;
  if (decision === 'reject' && !reject) return NextResponse.json({ error: 'Pick a reason so they know what to fix.' }, { status: 422 });

  const result = await rpc('admin_decide_id_verification', {
    p_id: id,
    p_decision: decision,
    p_reason_code: reject?.code ?? null,
    p_note: (body.note ?? '').trim() || null,
    p_actor: actorOf(ops),
    p_checklist: checklist,
  });
  if (result.error) return NextResponse.json({ error: `The database refused it: ${result.error}` }, { status: 409 });

  // Keep a legacy verification_requests row in step (the old app still reads it).
  const { data: v } = await opsVerificationDetail(id);
  if (v?.source === 'legacy') {
    await sb('verification_requests', {
      query: `id=eq.${encodeURIComponent(id)}`,
      method: 'PATCH',
      body: { status: decision === 'approve' ? 'approved' : 'rejected', reviewed_at: new Date().toISOString(), reviewer_note: (body.note ?? '').trim() || null },
    });
  }
  const next = (await opsVerificationQueue('submitted')).data?.rows[0]?.id ?? null;
  return NextResponse.json({ ok: true, next });
}
