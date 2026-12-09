import { revalidatePath } from 'next/cache';
import Link from 'next/link';
import { redirect } from 'next/navigation';

import { DataTable, SearchForm } from '@/components/ops/data-table';
import { Drawer } from '@/components/ops/drawer';
import { PageHeader } from '@/components/ops/frame';
import { Card, MoneyRow, Pill, Tabs, btn } from '@/components/ops/ui';
import { actorOf, opsFor, requireOps } from '@/lib/ops/auth';
import { audit } from '@/lib/ops/data';
import { kes } from '@/lib/ops/format';
import { sb } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

type Listing = {
  id: string;
  title: string;
  neighborhood: string | null;
  listing_category: string | null;
  status: string;
  is_test: boolean | null;
  is_demo: boolean | null;
  monthly_rent_kes: number | null;
  nightly_rate_kes: number | null;
  price_unit: string;
  created_at: string;
  published_at: string | null;
  owner_profile_id: string | null;
  photos_verified_at: string | null;
  profiles: { full_name: string | null; id_status: string | null } | null;
  listing_scores: { quality_score: number | null } | null;
};

const TABS = [
  ['active', 'Live', 'status=eq.active&is_test=is.false'],
  ['paused', 'Paused', 'status=eq.paused'],
  ['review', 'Under review', 'status=eq.under_review'],
  ['test', 'Test & demo', 'or=(is_test.is.true,is_demo.is.true)'],
] as const;
const PAGE = 30;
const SELECT = 'select=id,title,neighborhood,listing_category,status,is_test,is_demo,monthly_rent_kes,nightly_rate_kes,price_unit,created_at,published_at,owner_profile_id,photos_verified_at,profiles(full_name,id_status),listing_scores(quality_score)';

/** All listings (panel spec §4.1 companion): table + drawer, pause / unpause / photos verified. */
export default async function ListingsPage({ searchParams }: { searchParams: Promise<{ tab?: string; open?: string; q?: string; page?: string }> }) {
  await requireOps('/listings', ['verifier', 'support']);
  const params = await searchParams;
  const tab = TABS.some(([k]) => k === params.tab) ? params.tab! : 'active';
  const page = Math.max(0, Number(params.page ?? 0) || 0);
  const q = (params.q ?? '').trim();
  const filter = TABS.find(([k]) => k === tab)![2];
  const list = await sb<Listing>('listings', {
    query: `${SELECT}&${filter}${q ? `&or=(title.ilike.*${encodeURIComponent(q)}*,neighborhood.ilike.*${encodeURIComponent(q)}*,id.eq.${encodeURIComponent(q)})` : ''}&order=created_at.desc&limit=${PAGE}&offset=${page * PAGE}`,
    count: true,
  });
  const open = params.open ? (await sb<Listing>('listings', { query: `${SELECT}&id=eq.${encodeURIComponent(params.open)}` })).rows[0] : null;
  const base = (extra = '') => `/listings?tab=${tab}${q ? `&q=${encodeURIComponent(q)}` : ''}${page ? `&page=${page}` : ''}${extra}`;

  async function act(formData: FormData) {
    'use server';
    const ops = await opsFor(['verifier', 'support']);
    const id = String(formData.get('id') ?? '');
    const kind = String(formData.get('kind') ?? '');
    const reason = String(formData.get('reason') ?? '').trim();
    if (!reason) redirect(`/listings?open=${encodeURIComponent(id)}`);
    const patch = kind === 'pause' ? { is_paused: true } : kind === 'unpause' ? { is_paused: false } : kind === 'photos' ? { photos_verified_at: new Date().toISOString() } : null;
    if (!patch) redirect("/listings");
    await sb('listings', { query: `id=eq.${encodeURIComponent(id)}`, method: 'PATCH', body: patch });
    await audit(actorOf(ops), `listing_${kind}`, { listing: id, reason });
    revalidatePath('/listings');
    redirect(`/listings?open=${encodeURIComponent(id)}`);
  }

  return (
    <>
      <PageHeader crumb="Marketplace" title="Listings">
        <Link href="/photo-checks" className={btn.secondary + ' py-[7px]'}>
          Photo checks
        </Link>
        <SearchForm action="/listings" q={q} placeholder="Title, area or ID" hidden={{ tab }} />
      </PageHeader>
      <div className="flex flex-col gap-3.5 px-4 py-5 md:px-7">
        <Tabs label="Filter" items={TABS.map(([k, l]) => ({ href: `/listings?tab=${k}`, label: l, active: tab === k }))} />
        <DataTable
          rows={list.rows}
          rowKey={(r) => r.id}
          activeKey={params.open}
          rowHref={(r) => base(`&open=${encodeURIComponent(r.id)}`)}
          empty="No listings here."
          page={page}
          pageSize={PAGE}
          total={list.total}
          pageHref={(p) => `/listings?tab=${tab}${q ? `&q=${encodeURIComponent(q)}` : ''}&page=${p}`}
          columns={[
            { key: 'title', label: 'Listing', width: '1.8fr', render: (r) => r.title },
            { key: 'area', label: 'Area (from pin)', render: (r) => r.neighborhood ?? '—' },
            { key: 'cat', label: 'Type', width: '100px', render: (r) => (r.listing_category ?? 'rental').replace('_', ' ') },
            { key: 'price', label: 'Price', width: '150px', render: (r) => `${kes(r.price_unit === 'night' ? r.nightly_rate_kes : r.monthly_rent_kes)} / ${r.price_unit}` },
            { key: 'owner', label: 'Spacer', render: (r) => r.profiles?.full_name ?? '—' },
            { key: 'q', label: 'Quality', width: '70px', align: 'right', render: (r) => r.listing_scores?.quality_score ?? '—' },
          ]}
        />
      </div>
      {open ? (
        <Drawer title={open.title} closeHref={base()}>
          <div className="flex flex-wrap gap-1.5">
            <Pill tone={open.status === 'active' ? 'green' : 'amber'}>{open.status.replace('_', ' ')}</Pill>
            {open.is_test ? <Pill tone="grey">Test</Pill> : null}
            {open.is_demo ? <Pill tone="grey">Demo</Pill> : null}
            {open.photos_verified_at ? <Pill tone="green">Photos checked</Pill> : null}
            <Pill tone={open.profiles?.id_status === 'verified' ? 'green' : 'amber'}>Spacer ID {open.profiles?.id_status === 'verified' ? '✓' : 'not verified'}</Pill>
          </div>
          <Card className="num flex flex-col gap-2 p-3.5">
            <MoneyRow label="Area (from the pin)" value={open.neighborhood ?? '—'} />
            <MoneyRow label="Price" value={`${kes(open.price_unit === 'night' ? open.nightly_rate_kes : open.monthly_rent_kes)} / ${open.price_unit}`} />
            <MoneyRow label="Listing quality" value={open.listing_scores?.quality_score ?? '—'} />
            <MoneyRow label="Spacer" value={open.profiles?.full_name ?? '—'} />
          </Card>
          <div className="flex gap-2">
            <Link href={`/listings-review?id=${encodeURIComponent(open.id)}`} className={btn.secondary}>
              Open in review
            </Link>
            {open.owner_profile_id ? (
              <Link href={`/people?open=${open.owner_profile_id}`} className={btn.secondary}>
                Spacer profile
              </Link>
            ) : null}
          </div>
          <form action={act} className="flex flex-col gap-2">
            <input type="hidden" name="id" value={open.id} />
            <input name="reason" required placeholder="Reason (required)" className={btn.input} />
            <div className="flex flex-wrap gap-2">
              {open.status === 'paused' ? (
                <button type="submit" name="kind" value="unpause" className={btn.primary}>
                  Unpause
                </button>
              ) : (
                <button type="submit" name="kind" value="pause" className={btn.secondary}>
                  Pause
                </button>
              )}
              {!open.photos_verified_at ? (
                <button type="submit" name="kind" value="photos" className={btn.secondary}>
                  Mark photos checked
                </button>
              ) : null}
            </div>
          </form>
        </Drawer>
      ) : null}
    </>
  );
}
