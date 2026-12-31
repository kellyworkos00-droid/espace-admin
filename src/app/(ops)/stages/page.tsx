import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { PageHeader } from '@/components/ops/frame';
import { Card, CardTitle, Pill, btn } from '@/components/ops/ui';
import { actorOf, opsFor, requireOps } from '@/lib/ops/auth';
import { audit } from '@/lib/ops/data';
import { googleMapsLink, readStage } from '@/lib/ops/stages';
import { sb } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

type Stage = { id: string; name: string; lat: number; lng: number; is_active: boolean; created_at: string };

const field = (form: FormData, key: string) => String(form.get(key) ?? '');

/**
 * Matatu stages (20 Dec 2026): E-Space's own stage layer on the app's map.
 * Added here by hand -- nothing is seeded. A stage is deactivated, never deleted.
 * The app shows only active stages; with none, it shows nothing about stages.
 */
export default async function StagesPage({ searchParams }: { searchParams: Promise<{ done?: string; error?: string; edit?: string }> }) {
  await requireOps('/stages', ['support']);
  const params = await searchParams;
  const stages = await sb<Stage>('matatu_stages', { query: 'select=*&order=is_active.desc,name.asc&limit=1000' });
  const active = stages.rows.filter((s) => s.is_active).length;

  async function addStage(form: FormData) {
    'use server';
    const ops = await opsFor(['support']);
    const read = readStage({ name: field(form, 'name'), lat: field(form, 'lat'), lng: field(form, 'lng'), point: field(form, 'point') });
    if (!read.ok) redirect(`/stages?error=${encodeURIComponent(read.error)}`);
    const res = await sb('matatu_stages', { method: 'POST', body: { ...read.value, is_active: true } });
    if (res.error) redirect(`/stages?error=${encodeURIComponent('Could not save: ' + res.error)}`);
    await audit(actorOf(ops), 'matatu_stage_add', read.value);
    revalidatePath('/stages');
    redirect(`/stages?done=${encodeURIComponent(`Added ${read.value.name}. It shows on the app map now.`)}`);
  }

  async function editStage(form: FormData) {
    'use server';
    const ops = await opsFor(['support']);
    const id = field(form, 'id');
    const read = readStage({ name: field(form, 'name'), lat: field(form, 'lat'), lng: field(form, 'lng'), point: field(form, 'point') });
    if (!id) redirect('/stages');
    if (!read.ok) redirect(`/stages?edit=${id}&error=${encodeURIComponent(read.error)}`);
    const res = await sb('matatu_stages', { method: 'PATCH', query: `id=eq.${encodeURIComponent(id)}`, body: read.value });
    if (res.error) redirect(`/stages?edit=${id}&error=${encodeURIComponent('Could not save: ' + res.error)}`);
    await audit(actorOf(ops), 'matatu_stage_edit', { id, ...read.value });
    revalidatePath('/stages');
    redirect(`/stages?done=${encodeURIComponent(`Saved ${read.value.name}.`)}`);
  }

  async function setActive(form: FormData) {
    'use server';
    const ops = await opsFor(['support']);
    const id = field(form, 'id');
    const on = field(form, 'on') === '1';
    if (!id) redirect('/stages');
    const res = await sb('matatu_stages', { method: 'PATCH', query: `id=eq.${encodeURIComponent(id)}`, body: { is_active: on } });
    if (res.error) redirect(`/stages?error=${encodeURIComponent('Could not save: ' + res.error)}`);
    await audit(actorOf(ops), on ? 'matatu_stage_activate' : 'matatu_stage_deactivate', { id });
    revalidatePath('/stages');
    redirect(`/stages?done=${encodeURIComponent(on ? 'Stage is back on the map.' : 'Stage taken off the map.')}`);
  }

  return (
    <div className="flex w-full max-w-[1100px] flex-col gap-4 px-4 py-5 md:px-7">
      <PageHeader crumb="Marketplace" title="Matatu stages" />
      {params.done ? <p className="m-0 rounded-[8px] bg-green-soft px-3 py-2 text-green-light">{params.done}</p> : null}
      {params.error ? <p role="alert" className="m-0 rounded-[8px] bg-red-soft px-3 py-2 text-red">{params.error}</p> : null}
      {stages.error ? <p role="alert" className="m-0 rounded-[8px] bg-red-soft px-3 py-2 text-red">{stages.error}</p> : null}

      <Card className="flex flex-col gap-3 p-4">
        <CardTitle>Add a stage</CardTitle>
        <p className="m-0 text-muted">
          Stand at the stage (or find it in Google Maps), then type its latitude and longitude, or paste the Google Maps link. The app shows the stage on the map, and the walk to it from nearby homes.
        </p>
        <form action={addStage} className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1">
            <span className="text-[12px] text-muted">Name</span>
            <input name="name" required maxLength={80} placeholder="Roysambu stage" className={btn.input + ' w-[220px]'} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] text-muted">Latitude</span>
            <input name="lat" inputMode="decimal" placeholder="-1.2195" className={btn.input + ' num w-[120px]'} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] text-muted">Longitude</span>
            <input name="lng" inputMode="decimal" placeholder="36.8892" className={btn.input + ' num w-[120px]'} />
          </label>
          <label className="flex min-w-[260px] flex-1 flex-col gap-1">
            <span className="text-[12px] text-muted">Or paste a Google Maps link / &quot;lat, lng&quot;</span>
            <input name="point" placeholder="https://www.google.com/maps/@-1.2195,36.8892,17z" className={btn.input} />
          </label>
          <button type="submit" className={btn.primary}>
            Add stage
          </button>
        </form>
      </Card>

      <Card className="flex flex-col gap-2 p-4">
        <CardTitle right={<Pill tone={active ? 'green' : 'grey'}>{active} on the map</Pill>}>All stages</CardTitle>
        {stages.rows.length === 0 ? <p className="m-0 text-muted">No stages yet. Until you add one, the app hides the stage layer and every &quot;min to stage&quot; line.</p> : null}
        {stages.rows.map((s) =>
          params.edit === s.id ? (
            <form key={s.id} action={editStage} className="flex flex-wrap items-end gap-2 border-b border-raised py-2">
              <input type="hidden" name="id" value={s.id} />
              <input name="name" defaultValue={s.name} required maxLength={80} aria-label="Name" className={btn.input + ' w-[220px]'} />
              <input name="lat" defaultValue={String(s.lat)} aria-label="Latitude" className={btn.input + ' num w-[120px]'} />
              <input name="lng" defaultValue={String(s.lng)} aria-label="Longitude" className={btn.input + ' num w-[120px]'} />
              <input name="point" placeholder="or paste a link" aria-label="Google Maps link" className={btn.input + ' min-w-[200px] flex-1'} />
              <button type="submit" className={btn.primary}>
                Save
              </button>
              <a href="/stages" className={btn.secondary}>
                Cancel
              </a>
            </form>
          ) : (
            <div key={s.id} className="flex flex-wrap items-center gap-3 border-b border-raised py-2">
              <span className="min-w-[200px] font-semibold">{s.name}</span>
              <span className="num text-muted">
                {s.lat.toFixed(5)}, {s.lng.toFixed(5)}
              </span>
              <Pill tone={s.is_active ? 'green' : 'grey'}>{s.is_active ? 'On the map' : 'Off'}</Pill>
              <span className="flex-1" />
              <a href={googleMapsLink(s.lat, s.lng)} target="_blank" rel="noreferrer" className={btn.secondary}>
                Check in Google Maps
              </a>
              <a href={`/stages?edit=${s.id}`} className={btn.secondary}>
                Edit
              </a>
              <form action={setActive}>
                <input type="hidden" name="id" value={s.id} />
                <input type="hidden" name="on" value={s.is_active ? '0' : '1'} />
                <button type="submit" className={s.is_active ? btn.danger : btn.secondary}>
                  {s.is_active ? 'Deactivate' : 'Activate'}
                </button>
              </form>
            </div>
          )
        )}
      </Card>
    </div>
  );
}
