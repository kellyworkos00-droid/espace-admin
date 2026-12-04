import { Shell } from '@/components/shell';
import { Badge, LoadError, PageHead } from '@/components/ui';
import { requireAdmin } from '@/lib/auth';
import { hasServiceRole, sb } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

type Far = { listing_id: string; title: string; photo_id: number; photo_url: string; distance_from_pin_m: number; camera_time: string | null };
type Dup = { phash: string; listing_a: string; listing_b: string; photo_a: string; photo_b: string };

/**
 * Photo checks, for admins only:
 *   - taken more than 2 km from the listing's pin (the phone's GPS, kept privately)
 *   - the same photo (pHash) on listings of DIFFERENT Spacers: the stolen-photo sign
 * Decide on the listing from the Listings page, with a reason code.
 */
export default async function PhotoChecksPage() {
  await requireAdmin();
  const [far, dup] = await Promise.all([
    sb<Far>('photo_location_flags', { query: 'order=distance_from_pin_m.desc&limit=100' }),
    sb<Dup>('photo_duplicate_flags', { query: 'limit=100' }),
  ]);
  const km = (m: number) => `${(m / 1000).toFixed(1)} km`;
  return (
    <Shell badges={{ '/photo-checks': far.rows.length + dup.rows.length }}>
      <PageHead title="Photo checks" description="Photos taken far from the pin, and the same photo on two Spacers' listings. Location comes from the phone and is never shown to renters." />
      <LoadError error={far.error ?? dup.error} what="photo checks" keyed={hasServiceRole} />

      <h2 style={{ margin: '18px 0 8px' }}>Taken more than 2 km from the pin ({far.rows.length})</h2>
      {far.rows.length === 0 ? <p>None.</p> : null}
      {far.rows.map((row) => (
        <div key={row.photo_id} className="card" style={{ marginBottom: 10, display: 'flex', gap: 12, alignItems: 'center' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={row.photo_url} alt="" width={96} height={72} style={{ objectFit: 'cover', borderRadius: 8 }} />
          <div>
            <strong>{row.title}</strong> <span className="mono">{row.listing_id}</span>
            <div>
              <Badge value={`${km(row.distance_from_pin_m)} from the pin`} tone="amber" />
              {row.camera_time ? <span className="mono"> taken {new Date(row.camera_time).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi' })}</span> : null}
            </div>
          </div>
        </div>
      ))}

      <h2 style={{ margin: '22px 0 8px' }}>The same photo on two Spacers&apos; listings ({dup.rows.length})</h2>
      {dup.rows.length === 0 ? <p>None.</p> : null}
      {dup.rows.map((row) => (
        <div key={`${row.phash}-${row.listing_a}-${row.listing_b}`} className="card" style={{ marginBottom: 10, display: 'flex', gap: 12, alignItems: 'center' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={row.photo_a} alt="" width={96} height={72} style={{ objectFit: 'cover', borderRadius: 8 }} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={row.photo_b} alt="" width={96} height={72} style={{ objectFit: 'cover', borderRadius: 8 }} />
          <div className="mono">
            {row.listing_a} and {row.listing_b} · pHash {row.phash}
          </div>
        </div>
      ))}
    </Shell>
  );
}
