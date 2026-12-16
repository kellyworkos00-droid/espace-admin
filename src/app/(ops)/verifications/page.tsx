import { redirect } from 'next/navigation';

import { ErrorNote } from '@/components/ops/ui';
import { VerificationRoom } from '@/components/ops/verification-room';
import { actorOf, requireOps } from '@/lib/ops/auth';
import { opsVerificationDetail, opsVerificationOcr, opsVerificationQueue } from '@/lib/ops/data';
import { signIdImages } from '@/lib/ops/verify';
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
export default async function VerificationsPage({ searchParams }: { searchParams: Promise<{ tab?: string; id?: string; next?: string }> }) {
  const ops = await requireOps('/verifications', ['verifier']);
  const params = await searchParams;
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
        canDecide={ops.role === 'owner' || ops.role === 'verifier'}
      />
    </>
  );
}
