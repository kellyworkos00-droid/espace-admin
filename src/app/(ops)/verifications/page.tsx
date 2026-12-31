import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { ErrorNote } from '@/components/ops/ui';
import { VerificationRoom } from '@/components/ops/verification-room';
import { VerificationStuck } from '@/components/ops/verification-stuck';
import { actorOf, opsFor, requireOps } from '@/lib/ops/auth';
import { opsVerificationDetail, opsVerificationOcr, opsVerificationQueue } from '@/lib/ops/data';
import { signIdImages } from '@/lib/ops/verify';
import type { StuckRow } from '@/lib/ops/verification-status';
import { rpc } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

const TABS = { waiting: 'submitted', approved: 'verified', rejected: 'rejected' } as const;
type Tab = keyof typeof TABS;

/**
 * Verifications review room (redesign §3.2). Queue oldest first; the focused
 * submission's three images (ID front, back, selfie pair) through 5-minute
 * signed URLs, each view logged; typed vs read-from-ID; checklist-gated
 * Approve; one-tap reject reasons; auto-advance with a 10 s Undo.
 */
export default async function VerificationsPage({ searchParams }: { searchParams: Promise<{ tab?: string; id?: string; next?: string; done?: string }> }) {
  const ops = await requireOps('/verifications', ['verifier']);
  const params = await searchParams;
  // Stuck (31 Dec 2026): the daily safety check's results, live.
  const stuck = await rpc<StuckRow[]>('idv_stuck', {});
  const stuckRows = stuck.data ?? [];

  if (params.tab === 'stuck') {
    const counts = (await opsVerificationQueue('submitted')).data?.counts ?? { submitted: 0, verified: 0, rejected: 0 };
    async function askResubmit(form: FormData) {
      'use server';
      const who = await opsFor(['verifier']);
      const user = String(form.get('user') ?? '');
      const reason = String(form.get('reason') ?? '').trim();
      if (!user || reason.length < 3) redirect('/verifications?tab=stuck');
      const r = await rpc('admin_ask_resubmit', { p_user: user, p_reason: reason, p_actor: actorOf(who) });
      revalidatePath('/verifications');
      redirect(`/verifications?tab=stuck&done=${encodeURIComponent(r.error ? 'Could not: ' + r.error : 'Asked to resubmit. They were told, and they are back to Not started.')}`);
    }
    return (
      <VerificationStuck
        rows={stuckRows}
        error={stuck.error}
        tabs={[
          { key: 'waiting', label: 'Waiting', n: counts.submitted },
          { key: 'stuck', label: 'Stuck', n: stuckRows.length },
          { key: 'approved', label: 'Verified', n: counts.verified },
          { key: 'rejected', label: 'Not approved', n: counts.rejected },
        ]}
        canDecide={ops.role === 'owner' || ops.role === 'verifier'}
        askResubmit={askResubmit}
        done={params.done}
      />
    );
  }

  const tab: Tab = (params.tab as Tab) in TABS ? (params.tab as Tab) : 'waiting';
  const queue = await opsVerificationQueue(TABS[tab]);
  const rows = queue.data?.rows ?? [];
  if (params.next && rows[0]) redirect(`/verifications?id=${rows[0].id}`);

  const focusId = params.id && rows.some((r) => r.id === params.id) ? params.id : (params.id ?? rows[0]?.id ?? null);
  const detail = focusId ? await opsVerificationDetail(focusId) : null;
  const v = detail?.data ?? null;
  const images = v ? await signIdImages(v, actorOf(ops)) : [];
  // ID scanner v2: what the phone read (null for older submissions: the old panel shows).
  const ocr = v ? ((await opsVerificationOcr(v.id)).data ?? null) : null;
  const rewards = v ? await rpc<number>('account_balance', { p_kind: 'reward_pending', p_owner: v.user_id }) : null;

  return (
    <>
      {queue.error ? (
        <div className="p-6">
          <ErrorNote what="the verification queue" error={queue.error} />
        </div>
      ) : null}
      <VerificationRoom
        tab={tab}
        counts={queue.data?.counts ?? { submitted: 0, verified: 0, rejected: 0 }}
        avgReviewSeconds={queue.data?.avg_review_seconds ?? null}
        rows={rows}
        detail={v}
        images={images}
        ocr={ocr}
        rewardsWaiting={Number(rewards?.data ?? 0)}
        stuckCount={stuck.error ? null : stuckRows.length}
        canDecide={ops.role === 'owner' || ops.role === 'verifier'}
      />
    </>
  );
}
