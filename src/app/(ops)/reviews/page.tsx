import { revalidatePath } from 'next/cache';
import Link from 'next/link';
import { redirect } from 'next/navigation';

import { DataTable } from '@/components/ops/data-table';
import { Drawer } from '@/components/ops/drawer';
import { PageHeader } from '@/components/ops/frame';
import { Card, Pill, Tabs, btn } from '@/components/ops/ui';
import { actorOf, opsFor, requireOps } from '@/lib/ops/auth';
import { audit } from '@/lib/ops/data';
import { age } from '@/lib/ops/format';
import { sb } from '@/lib/supabase';

import { SpacerReviews } from './spacer-reviews';

export const dynamic = 'force-dynamic';

type Review = {
  id: string;
  rating: number | null;
  body: string | null;
  private_note: string | null;
  tags: string[] | null;
  status: string;
  spacer_reply: string | null;
  created_at: string;
  published_at: string | null;
  listing_id: string | null;
  listings: { title: string } | null;
  author: { full_name: string | null } | null;
};

const TABS = [
  ['published', 'Published', 'status=eq.published'],
  ['waiting', 'Waiting (double-blind)', 'status=eq.hidden_until_both'],
  ['low', 'Low ratings (≤ 2)', 'rating=lte.2'],
  ['removed', 'Removed', 'status=eq.removed'],
] as const;

/** Spacer ratings (16 Dec 2026): tenants rate the Spacer on rentals and commercial. */
const SPACER_TABS = [
  ['spacer', 'Spacer reviews: reported'],
  ['spacer_all', 'Spacer reviews: all'],
] as const;

/** Reviews & reports (panel spec §4.8): the same list + drawer pattern. */
export default async function ReviewsPage({ searchParams }: { searchParams: Promise<{ tab?: string; open?: string; done?: string; error?: string }> }) {
  await requireOps('/reviews', ['verifier', 'support']);
  const params = await searchParams;
  const tabItems = [...TABS.map(([k, l]) => ({ k, l })), ...SPACER_TABS.map(([k, l]) => ({ k, l }))];
  if (params.tab === 'spacer' || params.tab === 'spacer_all') {
    const spacerTab = params.tab;
    return (
      <>
        <PageHeader crumb="Marketplace" title="Reviews" />
        <div className="px-4 pt-5 md:px-7">
          <Tabs label="Filter" items={tabItems.map(({ k, l }) => ({ href: `/reviews?tab=${k}`, label: l, active: spacerTab === k }))} />
        </div>
        <SpacerReviews tab={spacerTab} openId={params.open} done={params.done} error={params.error} />
      </>
    );
  }
  const tab = TABS.some(([k]) => k === params.tab) ? params.tab! : 'published';
  const filter = TABS.find(([k]) => k === tab)![2];
  const select = 'select=id,rating,body,private_note,tags,status,spacer_reply,created_at,published_at,listing_id,listings(title),author:profiles!reviews_author_id_fkey(full_name)';
  const list = await sb<Review>('reviews', { query: `${select}&${filter}&order=created_at.desc&limit=100` });
  const open = params.open ? list.rows.find((r) => r.id === params.open) ?? (await sb<Review>('reviews', { query: `${select}&id=eq.${encodeURIComponent(params.open)}` })).rows[0] : null;

  async function setHidden(formData: FormData) {
    'use server';
    const ops = await opsFor(['verifier', 'support']);
    const id = String(formData.get('id') ?? '');
    const hide = formData.get('hide') === 'true';
    const reason = String(formData.get('reason') ?? '').trim();
    if (!reason) redirect(`/reviews?tab=${tab}&open=${id}&error=${encodeURIComponent('Every action needs a reason.')}`);
    const res = await sb('reviews', { query: `id=eq.${encodeURIComponent(id)}`, method: 'PATCH', body: { status: hide ? 'removed' : 'published' } });
    if (res.error) redirect(`/reviews?tab=${tab}&open=${id}&error=${encodeURIComponent(res.error)}`);
    await audit(actorOf(ops), hide ? 'review_hidden' : 'review_restored', { review: id, reason });
    revalidatePath('/reviews');
    redirect(`/reviews?tab=${tab}&done=1`);
  }

  return (
    <>
      <PageHeader crumb="Marketplace" title="Reviews">
        <Link href="/listings-review?tab=reported" className={btn.secondary + ' py-[7px]'}>
          Listing reports
        </Link>
      </PageHeader>
      <div className="flex flex-col gap-3.5 px-4 py-5 md:px-7">
        <Tabs label="Filter" items={tabItems.map(({ k, l }) => ({ href: `/reviews?tab=${k}`, label: l, active: tab === k }))} />
        {params.done ? <p className="m-0 rounded-[8px] bg-green-soft px-3 py-2 text-green-light">Saved and written to the audit log.</p> : null}
        {params.error ? <p role="alert" className="m-0 rounded-[8px] bg-red-soft px-3 py-2 text-red">{params.error}</p> : null}
        <DataTable
          rows={list.rows}
          rowKey={(r) => r.id}
          activeKey={params.open}
          rowHref={(r) => `/reviews?tab=${tab}&open=${r.id}`}
          empty="No reviews here."
          columns={[
            { key: 'stars', label: 'Rating', width: '90px', render: (r) => <span className={Number(r.rating) <= 2 ? 'text-red' : 'text-amber'}>{'★'.repeat(Number(r.rating ?? 0))}</span> },
            { key: 'listing', label: 'Listing', width: '1.4fr', render: (r) => r.listings?.title ?? '—' },
            { key: 'body', label: 'Review', width: '2fr', render: (r) => <span className="text-muted">{r.body ?? ''}</span> },
            { key: 'by', label: 'By', render: (r) => r.author?.full_name ?? '—' },
            { key: 'when', label: 'When', width: '70px', render: (r) => age(r.published_at ?? r.created_at) },
          ]}
        />
      </div>
      {open ? (
        <Drawer title="Review" closeHref={`/reviews?tab=${tab}`}>
          <div className="flex flex-wrap gap-1.5">
            <Pill tone="amber">{'★'.repeat(Number(open.rating ?? 0))}</Pill>
            <Pill tone={open.status === 'published' ? 'green' : 'grey'}>{open.status}</Pill>
            {(open.tags ?? []).map((t) => (
              <Pill key={t}>{t.replace(/_/g, ' ')}</Pill>
            ))}
          </div>
          <Card className="p-3.5 leading-normal">{open.body ? `“${open.body}”` : 'No written review.'}</Card>
          {open.private_note ? <Card className="p-3.5 leading-normal text-muted">Private note to E-Space: “{open.private_note}”</Card> : null}
          {open.spacer_reply ? <Card className="p-3.5 leading-normal text-muted">Spacer’s reply: “{open.spacer_reply}”</Card> : null}
          {open.listing_id ? (
            <Link href={`/listings?open=${encodeURIComponent(open.listing_id)}`} className="text-green-light no-underline hover:underline">
              Open the listing →
            </Link>
          ) : null}
          <form action={setHidden} className="flex flex-col gap-2">
            <input type="hidden" name="id" value={open.id} />
            <input type="hidden" name="hide" value={open.status === 'removed' ? 'false' : 'true'} />
            <input name="reason" required placeholder="Reason (required)" className={btn.input} />
            <button type="submit" className={open.status === 'removed' ? btn.secondary : btn.danger}>
              {open.status === 'removed' ? 'Restore review' : 'Remove review (extortion, abuse, off-platform)'}
            </button>
          </form>
        </Drawer>
      ) : null}
    </>
  );
}
