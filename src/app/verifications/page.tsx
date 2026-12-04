import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { VerifyReview } from '@/components/verify-review';
import { Shell } from '@/components/shell';
import { LoadError, PageHead, ago } from '@/components/ui';
import { requireAdmin } from '@/lib/auth';
import { CHECKLIST, DOC_LABELS, IDV_REJECT_REASONS, maskNumber, slaTone } from '@/lib/idv';
import { getIdVerifications, getProfiles, signedUrls, type IdVerificationRow, type ProfileRow } from '@/lib/queries';
import { hasServiceRole, rpc, sb } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

const FILTERS = ['submitted', 'verified', 'rejected', 'all'] as const;
type Filter = (typeof FILTERS)[number];
const FILTER_LABELS: Record<Filter, string> = { submitted: 'Waiting', verified: 'Verified', rejected: 'Rejected', all: 'All' };

/**
 * The verification review room (ID spec §3, admin spec §3).
 *
 * Reads id_verifications (the new manual-review table), opens the private
 * id-documents bucket through 5-minute server signed URLs, logs every image
 * view, and decides through admin_decide_id_verification. Legacy rows
 * (mirrored from verification_requests, in the verification-docs bucket) are
 * signed from there and decided the same way.
 */
export default async function VerificationsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; id?: string; error?: string }>;
}) {
  await requireAdmin();
  const params = await searchParams;
  const status: Filter = (FILTERS as readonly string[]).includes(params.status ?? '') ? (params.status as Filter) : 'submitted';

  const [queue, profilesResult] = await Promise.all([getIdVerifications(status), getProfiles()]);
  const rows = queue.rows;
  const byId = new Map<string, ProfileRow>(profilesResult.rows.map((p) => [p.id, p]));

  // The focused submission: the one asked for, else the first in the queue.
  const focus = (params.id ? rows.find((r) => r.id === params.id) : rows[0]) ?? null;

  // Sign only the focused submission's photos (5 minutes), from its own bucket.
  let slots: { key: string; label: string; url: string | null }[] = [];
  if (focus) {
    const paths = [focus.front_path, focus.back_path, focus.selfie_path, focus.selfie_path_2];
    const links = await signedUrls(focus.bucket, paths, 300);
    slots = [
      { key: 'front', label: 'ID front', path: focus.front_path },
      { key: 'back', label: 'ID back', path: focus.back_path },
      { key: 'selfie', label: 'Selfie', path: focus.selfie_path },
      { key: 'selfie2', label: 'Selfie (blink)', path: focus.selfie_path_2 },
    ]
      .filter((s) => focus.id_type !== 'passport' || s.key !== 'back')
      .map((s) => ({ key: s.key, label: s.label, url: s.path ? links.get(s.path) ?? null : null }));

    // Log the view of each image the reviewer is about to see.
    for (const s of slots) if (s.url) await rpc('admin_log_id_view', { p_id: focus.id, p_slot: s.key, p_actor: 'console-admin' });
  }

  const idx = focus ? rows.findIndex((r) => r.id === focus.id) : -1;
  const hrefFor = (i: number) => (rows[i] ? `/verifications?status=${status}&id=${rows[i].id}` : null);

  async function decide(formData: FormData) {
    'use server';
    await requireAdmin();
    const id = String(formData.get('id') ?? '');
    const decision = String(formData.get('decision') ?? '');
    const home = `/verifications?status=submitted`;
    if (!id || (decision !== 'approve' && decision !== 'reject')) redirect(home);

    let reasonCode: string | null = null;
    let note = String(formData.get('note') ?? '').trim() || null;
    let checklist: Record<string, boolean> = {};
    if (decision === 'reject') {
      reasonCode = String(formData.get('reason') ?? '');
      if (!IDV_REJECT_REASONS.some((r) => r.value === reasonCode)) {
        redirect(`${home}&id=${id}&error=${encodeURIComponent('Pick a reason so they know what to fix.')}`);
      }
    } else {
      try {
        checklist = JSON.parse(String(formData.get('checklist') ?? '{}'));
      } catch {
        checklist = {};
      }
      if (!CHECKLIST.every((c) => checklist[c.key])) {
        redirect(`${home}&id=${id}&error=${encodeURIComponent('Tick every checklist item before approving.')}`);
      }
    }

    const result = await rpc<{ ok?: boolean }>('admin_decide_id_verification', {
      p_id: id,
      p_decision: decision,
      p_reason_code: reasonCode,
      p_note: note,
      p_actor: 'console-admin',
      p_checklist: checklist,
    });
    if (result.error) {
      redirect(`${home}&id=${id}&error=${encodeURIComponent(`The database refused the change: ${result.error}`)}`);
    }

    // Keep a legacy verification_requests row in step, for the old app's reads.
    const row = (await getIdVerifications('all')).rows.find((r) => r.id === id);
    if (row?.source === 'legacy') {
      await sb('verification_requests', {
        query: `id=eq.${id.replace(/'/g, '')}`,
        method: 'PATCH',
        body: { status: decision === 'approve' ? 'approved' : 'rejected', reviewed_at: new Date().toISOString(), reviewer_note: note },
      }).catch(() => undefined);
    }

    revalidatePath('/verifications');
    // Auto-advance: open the next still-waiting submission.
    const next = (await getIdVerifications('submitted')).rows[0];
    redirect(next ? `${home}&id=${next.id}` : home);
  }

  const waiting = status === 'submitted' ? rows.length : rows.filter((r) => r.status === 'submitted').length;

  return (
    <Shell>
      <PageHead title="Verifications" description={waiting ? `${waiting} waiting, oldest first` : "Nothing waiting. Nice work."} />

      <nav className="idv-filters">
        {FILTERS.map((f) => (
          <a key={f} href={`/verifications?status=${f}`} className={f === status ? 'on' : ''}>
            {FILTER_LABELS[f]}
          </a>
        ))}
      </nav>

      {queue.error ? <LoadError error={queue.error} what="verifications" keyed={hasServiceRole} /> : null}
      {params.error ? <p className="idv-error">{params.error}</p> : null}

      <div className="idv-room">
        <aside className="idv-queue">
          {rows.length === 0 ? <p className="idv-empty">Nothing here.</p> : null}
          {rows.map((r) => {
            const person = byId.get(r.user_id);
            const tone = slaTone(r.submitted_at);
            return (
              <a key={r.id} href={`/verifications?status=${status}&id=${r.id}`} className={`idv-qrow ${focus?.id === r.id ? 'on' : ''}`}>
                <span className={`idv-dot ${tone}`} />
                <span className="idv-qname">{person?.full_name || person?.email || r.user_id.slice(0, 8)}</span>
                <span className="idv-qmeta">
                  {DOC_LABELS[r.id_type] ?? r.id_type} · attempt {r.attempt} · {ago(r.submitted_at)}
                  {tone === 'red' ? ' ⚠' : ''}
                </span>
              </a>
            );
          })}
        </aside>

        <section className="idv-focus">
          {!focus ? (
            <p className="idv-empty">Select a submission.</p>
          ) : (
            <>
              <header className="idv-head">
                <div>
                  <h2>{byId.get(focus.user_id)?.full_name || focus.full_name || 'Applicant'}</h2>
                  <p>
                    {DOC_LABELS[focus.id_type] ?? focus.id_type} · attempt {focus.attempt} · waiting {ago(focus.submitted_at)}
                    {byId.get(focus.user_id)?.is_internal ? ' · internal' : ''}
                  </p>
                </div>
                <span className={`idv-sla ${slaTone(focus.submitted_at)}`}>{slaTone(focus.submitted_at) === 'red' ? 'Over 48 h' : slaTone(focus.submitted_at) === 'amber' ? '24–48 h' : 'Under 24 h'}</span>
              </header>

              {focus.status !== 'submitted' ? (
                <p className="idv-decided">Already {focus.status}{focus.reject_reason_code ? ` · ${focus.reject_reason_code}` : ''}.</p>
              ) : (
                <VerifyReview
                  verificationId={focus.id}
                  typedName={focus.full_name}
                  typedNumber={maskNumber(focus.id_number)}
                  ocrName={focus.ocr_name}
                  ocrNumber={focus.ocr_number ? maskNumber(focus.ocr_number) : null}
                  quality={focus.client_quality}
                  slots={slots}
                  duplicate={Boolean(focus.duplicate_of && focus.duplicate_of.length > 0)}
                  nextHref={hrefFor(idx + 1)}
                  prevHref={hrefFor(idx - 1)}
                  decide={decide}
                />
              )}
            </>
          )}
        </section>
      </div>
    </Shell>
  );
}
