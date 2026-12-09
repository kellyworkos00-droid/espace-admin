import { revalidatePath } from 'next/cache';
import Link from 'next/link';
import { redirect } from 'next/navigation';

import { ListingActions } from '@/components/ops/listing-actions';
import { Card, Empty, ErrorNote, Pill, Tabs } from '@/components/ops/ui';
import { actorOf, opsFor, requireOps } from '@/lib/ops/auth';
import { audit, opsListingFlags, opsListingPhotos, type ListingFlagRow } from '@/lib/ops/data';
import { age, roleLabel, shortName } from '@/lib/ops/format';
import { rpc, sb } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

const TABS = [
  ['all', 'All'],
  ['location', 'Location mismatch'],
  ['photo', 'Photo far from pin'],
  ['duplicate', 'Duplicate photos'],
  ['reported', 'Reported'],
] as const;

function reasonLine(r: ListingFlagRow): { chip: string; tone: 'red' | 'amber'; line: string } {
  const d = r.detail as Record<string, unknown>;
  if (r.kind === 'location') return { chip: `${r.km} km off`, tone: 'red', line: `Says ${d.typed ?? '—'} · pin in ${d.from_pin ?? '—'}` };
  if (r.kind === 'photo') return { chip: `Photo ${r.km} km`, tone: 'amber', line: `${d.far_photos} of ${d.photos} photos taken far away` };
  if (r.kind === 'duplicate') return { chip: 'Duplicate', tone: 'amber', line: 'Same photos as another Spacer’s listing' };
  return { chip: 'Reported', tone: 'amber', line: `${d.reports} report${Number(d.reports) === 1 ? '' : 's'} · ${String(d.reason ?? '').replace(/_/g, ' ')}` };
}

/** Listings review (redesign §3.3). */
export default async function ListingsReview({ searchParams }: { searchParams: Promise<{ tab?: string; id?: string; done?: string; error?: string }> }) {
  await requireOps('/listings-review');
  const params = await searchParams;
  const tab = TABS.some(([k]) => k === params.tab) ? params.tab! : 'all';
  const flags = await opsListingFlags(tab);
  const rows = flags.data?.rows ?? [];
  // One row per listing in the list (a listing can carry several flags).
  const byListing = new Map<string, ListingFlagRow[]>();
  for (const r of rows) byListing.set(r.listing_id, [...(byListing.get(r.listing_id) ?? []), r]);
  const listingIds = [...byListing.keys()];
  const focusId = params.id && byListing.has(params.id) ? params.id : listingIds[0];
  const focusFlags = focusId ? byListing.get(focusId)! : [];
  const focus = focusFlags[0];

  const [photos, listingRow] = focusId
    ? await Promise.all([
        opsListingPhotos(focusId),
        sb<{ id: string; area: string; neighborhood: string; place_id: string | null; formatted_address: string | null; pin_latitude: number | null; owner_profile_id: string }>('listings', {
          query: `select=id,area,neighborhood,place_id,formatted_address,pin_latitude,owner_profile_id&id=eq.${encodeURIComponent(focusId)}`,
        }),
      ])
    : [null, null];
  const listing = listingRow?.rows[0];
  const loc = focusFlags.find((f) => f.kind === 'location');
  const typed = String((loc?.detail as Record<string, unknown> | undefined)?.typed ?? listing?.area ?? '—');
  const fromPin = String((loc?.detail as Record<string, unknown> | undefined)?.from_pin ?? listing?.neighborhood ?? '—');
  const ph = photos?.data ?? [];
  const withGps = ph.filter((p) => p.has_gps && p.distance_m !== null);
  const near = withGps.filter((p) => (p.distance_m ?? 0) <= 100).length;
  const verdict =
    loc && withGps.length && near >= Math.ceil(withGps.length / 2)
      ? `Photos match the pin, so the house is probably in ${fromPin} and the typed area is wrong. Not a scam signal.`
      : loc && withGps.length
        ? `Most photos were taken away from the pin as well as the typed area. Ask the Spacer to confirm where the house is before it goes live.`
        : focusFlags.some((f) => f.kind === 'duplicate')
          ? 'The same photos appear on another Spacer’s listing. One of the two may not be real.'
          : focusFlags.some((f) => f.kind === 'photo')
            ? 'Some photos were taken far from the pin. They may be of another house.'
            : 'Read the reports and look at the photos before deciding.';
  const message = loc
    ? `Hi ${shortName(focus?.owner.name).split(' ')[0]}, your listing says ${typed} but the pin and your photos are in ${fromPin}. Please confirm the pin on the right building and we'll put it live again.`
    : `Hi ${shortName(focus?.owner.name).split(' ')[0]}, we need you to check your listing “${focus?.title}” before it goes live again: ${reasonLine(focus ?? ({ kind: 'reported', detail: {} } as ListingFlagRow)).line.toLowerCase()}.`;

  async function act(formData: FormData) {
    'use server';
    const ops = await opsFor(['verifier', 'support']);
    const id = String(formData.get('id') ?? '');
    const kind = String(formData.get('kind') ?? '');
    const reason = String(formData.get('reason') ?? '').trim();
    const msg = String(formData.get('message') ?? '').trim();
    const area = String(formData.get('area') ?? '').trim();
    const back = `/listings-review?tab=${tab}&id=${encodeURIComponent(id)}`;
    if (!id || !reason) redirect(`${back}&error=${encodeURIComponent('Every action needs a reason.')}`);
    const actor = actorOf(ops);
    const owner = String(formData.get('owner') ?? '');
    const patch: Record<string, unknown> =
      kind === 'request'
        ? { review_reason: `changes_requested: ${reason}`.slice(0, 300) }
        : kind === 'fix'
          ? { area, neighborhood: area, location_needs_review: false, review_reason: null }
          : kind === 'pause'
            ? { is_paused: true }
            : kind === 'remove'
              ? { is_paused: true, review_reason: `removed_fake: ${reason}`.slice(0, 300) }
              : {};
    if (!Object.keys(patch).length) redirect(back);
    const res = await sb('listings', { query: `id=eq.${encodeURIComponent(id)}`, method: 'PATCH', body: patch });
    if (res.error) redirect(`${back}&error=${encodeURIComponent(res.error)}`);
    await sb('moderation_decisions', {
      method: 'POST',
      body: { subject_type: 'listing', subject_id: id, decision: kind === 'fix' ? 'approved' : kind === 'remove' ? 'removed' : kind === 'pause' ? 'paused' : 'warned', reason_code: kind === 'remove' ? 'fake_listing' : kind === 'fix' || kind === 'request' ? 'wrong_location' : 'other', notes: reason, decided_by: actor },
    });
    if (kind === 'request' && owner && msg) {
      await rpc('notify_profile', { p_profile: owner, p_title: 'Please check your listing', p_body: msg.slice(0, 400), p_route: '/my-listings', p_meta: { listing: id, kind: 'listing_changes_requested' } });
    }
    if (kind === 'remove' || kind === 'fix') {
      await sb('listing_reports', { query: `listing_id=eq.${encodeURIComponent(id)}&status=in.(open,reviewing)`, method: 'PATCH', body: { status: 'actioned', reviewer_note: reason, reviewed_at: new Date().toISOString() } });
    }
    await audit(actor, `listing_${kind}`, { listing: id, reason, area: kind === 'fix' ? area : undefined, message: kind === 'request' ? msg : undefined });
    revalidatePath('/listings-review');
    redirect(`/listings-review?tab=${tab}&done=${kind}`);
  }

  const counts = flags.data?.counts;
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 md:px-6">
        <div className="flex flex-wrap items-center gap-3.5">
          <h1 className="m-0 text-[16px] font-semibold">Listings review</h1>
          <Tabs
            label="Queue"
            items={TABS.map(([k, label]) => ({ href: `/listings-review?tab=${k}`, label, count: counts?.[k as keyof typeof counts] ?? 0, active: tab === k }))}
          />
        </div>
      </header>
      {flags.error ? (
        <div className="p-6">
          <ErrorNote what="listing flags" error={flags.error} />
        </div>
      ) : null}
      {params.done ? <p className="mx-6 mt-4 mb-0 rounded-[8px] bg-green-soft px-3 py-2 text-green-light">Done. Recorded with your reason in the audit log.</p> : null}
      {params.error ? <p role="alert" className="mx-6 mt-4 mb-0 rounded-[8px] bg-red-soft px-3 py-2 text-red">{params.error}</p> : null}

      <div className="flex flex-1 flex-wrap">
        <section aria-label="Queue" className="w-full border-border md:max-w-[300px] md:flex-[1_1_260px] md:border-r">
          {listingIds.length === 0 ? <Empty title="Nothing to review." line="No listing has a flag in this queue." /> : null}
          {listingIds.map((id) => {
            const f = byListing.get(id)!;
            const r = reasonLine(f[0]);
            const on = id === focusId;
            return (
              <Link
                key={id}
                href={`/listings-review?tab=${tab}&id=${encodeURIComponent(id)}`}
                scroll={false}
                className={`ops-row flex flex-col gap-1 border-b border-raised px-4 py-3 text-text no-underline ${on ? 'bg-green-soft shadow-[inset_3px_0_0_#2BB38A]' : ''}`}
              >
                <div className="flex justify-between gap-2">
                  <span className="font-semibold">{f[0].title}</span>
                  <Pill tone={r.tone} className="text-[11px]">
                    {r.chip}
                  </Pill>
                </div>
                <span className="text-muted">{r.line}</span>
              </Link>
            );
          })}
        </section>

        {focus ? (
          <section aria-label="Review" className="flex min-w-0 flex-[999_1_560px] flex-col gap-3.5 px-4 py-5 md:px-6">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-col gap-0.5">
                <span className="text-[17px] font-semibold">
                  {focus.title} · {focus.price_label}
                </span>
                <span className="text-muted">
                  Listed by {shortName(focus.owner.name)} · {roleLabel(focus.owner.kind)} · listing quality {focus.quality ?? '—'} · published {age(focus.published_at)} ago
                </span>
              </div>
              <span className={`rounded-[8px] px-2.5 py-[5px] font-semibold ${reasonLine(focus).tone === 'red' ? 'bg-red-soft text-red' : 'bg-amber-soft text-amber'}`}>
                {focusFlags.map((f) => (f.kind === 'location' ? `Location mismatch · ${f.km} km` : reasonLine(f).chip)).join(' · ')}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <Card className="flex flex-col gap-2.5 p-3.5">
                <h2 className="m-0 text-[13px] font-semibold">Pin vs claimed area</h2>
                <svg viewBox="0 0 420 230" width="100%" height="230" role="img" aria-label={`Map sketch: claimed ${typed}, pin in ${fromPin}${loc ? `, ${loc.km} km apart` : ''}`}>
                  <rect width="420" height="230" rx="8" fill="#0A0F0D" />
                  <g stroke="#1A2320" strokeWidth="6" fill="none" strokeLinecap="round">
                    <path d="M0 170 C120 150 200 120 420 40" />
                    <path d="M60 230 C90 160 120 90 150 0" />
                  </g>
                  <circle cx="110" cy="165" r="42" fill="#2BB38A" fillOpacity="0.14" stroke="#2BB38A" strokeDasharray="4 4" />
                  {loc ? <path d="M118 158 L322 58" stroke="#F26B5B" strokeWidth="1.5" strokeDasharray="5 5" fill="none" /> : null}
                  <circle cx={loc ? 330 : 110} cy={loc ? 54 : 165} r="9" fill={loc ? '#F26B5B' : '#6FE0B8'} stroke="#000" strokeWidth="2" />
                  {loc ? (
                    <>
                      <rect x="250" y="70" width="64" height="22" rx="6" fill="#2A1210" />
                      <text x="282" y="85" textAnchor="middle" fontSize="12" fill="#F26B5B">
                        {loc.km} km
                      </text>
                    </>
                  ) : null}
                  <text x="110" y="214" textAnchor="middle" fontSize="12" fill="#6FE0B8">
                    {typed} (claimed)
                  </text>
                  <text x={loc ? 330 : 110} y={loc ? 34 : 140} textAnchor="middle" fontSize="12" fill="#F5F5F4">
                    Pin: {fromPin}
                  </text>
                </svg>
                <div className="num grid grid-cols-2 gap-1.5 text-muted">
                  <span>Typed area</span>
                  <span className="text-text">{typed}</span>
                  <span>Area from pin</span>
                  <span className={loc ? 'text-red' : 'text-text'}>{fromPin}</span>
                  <span>Pin set by</span>
                  <span className="text-text">{listing?.place_id ? 'Address search (Google), not confirmed' : listing?.pin_latitude ? 'Map pin' : 'Not set'}</span>
                </div>
              </Card>
              <Card className="flex flex-col gap-2.5 p-3.5">
                <h2 className="m-0 text-[13px] font-semibold">Photos · taken where?</h2>
                <div className="grid grid-cols-3 gap-2">
                  {ph.slice(0, 9).map((p) => (
                    <div key={p.id} className="flex flex-col gap-1">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={p.url} alt="" className="aspect-[1.3] w-full rounded-[8px] bg-[#161616] object-cover" loading="lazy" />
                      <span className={`text-[12px] ${!p.has_gps || p.distance_m === null ? 'text-muted' : p.distance_m <= 100 ? 'text-green' : 'text-amber'}`}>
                        {!p.has_gps || p.distance_m === null ? 'No location' : p.distance_m <= 100 ? `${p.distance_m} m from pin ✓` : p.distance_m >= 1000 ? `${(p.distance_m / 1000).toFixed(1)} km away` : `${p.distance_m} m away`}
                      </span>
                    </div>
                  ))}
                  {ph.length === 0 ? <span className="col-span-3 text-muted">No photos.</span> : null}
                </div>
                <p className="m-0 text-[12px] text-muted">{verdict}</p>
              </Card>
            </div>

            <ListingActions id={focus.listing_id} owner={focus.owner.id} fromPin={loc ? fromPin : null} message={message} act={act} />
          </section>
        ) : null}
      </div>
    </>
  );
}
