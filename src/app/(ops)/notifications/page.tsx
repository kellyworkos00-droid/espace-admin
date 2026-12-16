import { revalidatePath } from 'next/cache';
import Link from 'next/link';
import { redirect } from 'next/navigation';

import { PageHeader } from '@/components/ops/frame';
import { Card, CardTitle, Empty, ErrorNote, Pill, StatusDot, Tabs, btn } from '@/components/ops/ui';
import { actorOf, opsFor, requireOps } from '@/lib/ops/auth';
import { audit, opsHomesDryRun, opsNotificationTemplates, opsPushOverview, opsPushUser, type NotificationTemplate } from '@/lib/ops/data';
import { age, clock } from '@/lib/ops/format';
import { rpc, sb } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

const TABS = [
  ['overview', 'Delivery'],
  ['lookup', 'Person lookup'],
  ['homes', 'Homes near you'],
  ['templates', 'Templates'],
] as const;
const SLOTS = ['08:00', '13:00', '18:30'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function back(tab: string, extra: Record<string, string | undefined> = {}) {
  const q = new URLSearchParams({ tab });
  for (const [k, v] of Object.entries(extra)) if (v) q.set(k, v);
  return `/notifications?${q.toString()}`;
}

/** A person by id, phone or email. Names and phones are shown to support only, as in People. */
async function findPerson(input: string): Promise<string | null> {
  const v = input.trim();
  if (!v) return null;
  if (UUID.test(v)) return v;
  const field = v.includes('@') ? 'email' : 'phone';
  const value = field === 'phone' ? v.replace(/\s+/g, '').replace(/^0/, '+254') : v.toLowerCase();
  const r = await sb<{ id: string }>('profiles', { query: `select=id&${field}=eq.${encodeURIComponent(value)}&limit=1` });
  return r.rows[0]?.id ?? null;
}

/* ------------------------------------------------------------------ actions */

async function sendTest(formData: FormData) {
  'use server';
  const o = await opsFor(['support']);
  const user = String(formData.get('user') ?? '');
  const install = String(formData.get('install') ?? '');
  const r = await rpc<{ ok: boolean; reason?: string; notification_id?: string }>('push_v2_test', { p_user: user, p_install_id: install });
  if (r.error || !r.data?.ok) redirect(back('lookup', { user, error: r.error ?? `Not sent: ${r.data?.reason ?? 'unknown'}` }));
  await audit(actorOf(o), 'push_test_sent', { user_id: user, install_id: install, notification_id: r.data?.notification_id });
  revalidatePath('/notifications');
  redirect(back('lookup', { user, done: 'Test sent. It should arrive in under 10 seconds if push v2 is on.' }));
}

async function saveTemplate(formData: FormData) {
  'use server';
  const o = await opsFor(['support']);
  const key = String(formData.get('key') ?? '');
  const patch: Record<string, string> = {};
  for (const f of ['title', 'body', 'title_v2', 'body_v2', 'title_sw', 'body_sw']) {
    const v = formData.get(f);
    if (v !== null) patch[f] = String(v);
  }
  if (!patch.title?.trim() || !patch.body?.trim()) redirect(back('templates', { key, error: 'A template needs a title and a body.' }));
  if ((patch.title_v2 || patch.title || '').length > 40 && key.startsWith('homes_')) redirect(back('templates', { key, error: 'Titles must stay under 40 characters.' }));
  if (/!/.test(Object.values(patch).join(''))) redirect(back('templates', { key, error: 'No exclamation marks (E-Space writing rules).' }));
  const r = await rpc<NotificationTemplate>('ops_update_template', { p_key: key, p_patch: patch, p_actor: actorOf(o) });
  if (r.error) redirect(back('templates', { key, error: r.error }));
  await audit(actorOf(o), 'notification_template_updated', { key, version: r.data?.version, fields: Object.keys(patch) });
  revalidatePath('/notifications');
  redirect(back('templates', { key, done: `Saved ${key} as version ${r.data?.version}.` }));
}

/* ------------------------------------------------------------------ page */

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ops = await requireOps('/notifications');
  const p = await searchParams;
  const tab = TABS.some(([k]) => k === p.tab) ? p.tab! : 'overview';
  const canEdit = ops.role === 'owner' || ops.role === 'support';

  return (
    <>
      <PageHeader crumb="Insights" title="Notifications" />
      <div className="flex w-full max-w-[1240px] flex-col gap-[18px] px-4 pt-6 pb-10 md:px-7">
        <Tabs label="Notifications" items={TABS.map(([k, label]) => ({ href: back(k), label, active: k === tab }))} />
        {p.done ? <p className="m-0 rounded-[8px] bg-green-soft px-3 py-2 text-green">{p.done}</p> : null}
        {p.error ? <p className="m-0 rounded-[8px] bg-red-soft px-3 py-2 text-red">{p.error}</p> : null}
        {tab === 'overview' ? <Overview /> : null}
        {tab === 'lookup' ? <Lookup q={p.q} user={p.user} canSend={canEdit} /> : null}
        {tab === 'homes' ? <Homes q={p.q} slot={p.slot} /> : null}
        {tab === 'templates' ? <Templates selected={p.key} canEdit={canEdit} /> : null}
      </div>
    </>
  );
}

function Stat({ label, value, tone, note }: { label: string; value: string; tone?: 'green' | 'amber' | 'red'; note?: string }) {
  return (
    <Card className="flex flex-col gap-1 p-4">
      <span className="text-[12px] text-muted">{label}</span>
      <span className={`num text-[24px] font-semibold ${tone === 'red' ? 'text-red' : tone === 'amber' ? 'text-amber' : tone === 'green' ? 'text-green' : ''}`}>{value}</span>
      {note ? <span className="text-[12px] text-faint">{note}</span> : null}
    </Card>
  );
}

async function Overview() {
  const r = await opsPushOverview();
  if (r.error || !r.data) return <ErrorNote what="push health" error={r.error ?? 'no data'} />;
  const h = r.data;
  const rateTone = (v: number | null) => (v === null ? undefined : v >= 95 ? 'green' : v >= 80 ? 'amber' : 'red');
  return (
    <>
      <div className="flex items-center gap-2.5">
        <StatusDot tone={h.dispatcher_on ? 'green' : 'grey'} />
        <span>{h.dispatcher_on ? 'Push v2 is sending (FCM v1).' : 'Push v2 is switched off: the old Expo sender is still doing the work.'}</span>
        <Pill tone={h.homes_switch ? 'green' : 'grey'}>Homes near you {h.homes_switch ? 'on' : 'off'}</Pill>
      </div>
      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat label="Delivery rate, 24 h" value={h.delivery_rate_24h === null ? '—' : `${h.delivery_rate_24h}%`} tone={rateTone(h.delivery_rate_24h)} note={`${h.deliveries_24h} deliveries · target 95%`} />
        <Stat label="Delivery rate, 7 d" value={h.delivery_rate_7d === null ? '—' : `${h.delivery_rate_7d}%`} tone={rateTone(h.delivery_rate_7d)} />
        <Stat label="Confirmed on the phone, 24 h" value={h.confirmed_rate_24h === null ? '—' : `${h.confirmed_rate_24h}%`} note="In the tray or tapped" />
        <Stat label="Dispatcher last run" value={h.dispatcher_last_run ? age(h.dispatcher_last_run) : 'never'} tone={h.dispatcher_on && !h.dispatcher_last_run ? 'red' : undefined} note={`${h.queued_now} waiting now`} />
        <Stat label="People reachable" value={String(h.reachable_people)} note={`${h.devices_active} phones · ${h.legacy_expo_tokens} old-build tokens`} />
        <Stat label="No delivery in 7 days" value={String(h.devices_no_success_7d)} tone={h.devices_no_success_7d ? 'amber' : undefined} />
        <Stat label="Devices disabled, 7 d" value={String(h.devices_disabled_7d)} note="Dead or replaced tokens" />
        <Stat label="Notifications off" value={String(h.devices_permission_denied)} note="Phones that checked in with permission denied" />
      </section>
      <section className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <Card className="flex flex-col gap-2 p-4">
          <CardTitle>Open rate by type, 7 days</CardTitle>
          {h.open_rate_by_type_7d.length ? (
            <table className="w-full text-left text-[13px]">
              <thead className="text-muted"><tr><th className="py-1 font-normal">Type</th><th className="font-normal">Sent</th><th className="font-normal">Opened</th><th className="font-normal">Rate</th></tr></thead>
              <tbody>
                {h.open_rate_by_type_7d.map((t) => (
                  <tr key={t.type} className="border-t border-line"><td className="py-1.5">{t.type}</td><td className="num">{t.sent}</td><td className="num">{t.opened}</td><td className="num">{t.rate === null ? '—' : `${t.rate}%`}</td></tr>
                ))}
              </tbody>
            </table>
          ) : <Empty title="Nothing sent through push v2 yet" />}
        </Card>
        <Card className="flex flex-col gap-2 p-4">
          <CardTitle>Failures by code, 24 h</CardTitle>
          {Object.keys(h.failures_by_code_24h).length ? Object.entries(h.failures_by_code_24h).map(([code, n]) => (
            <div key={code} className="flex justify-between"><span className="text-muted">{code}</span><span className="num">{n}</span></div>
          )) : <Empty title="No failures" />}
          <CardTitle>Dispatcher runs</CardTitle>
          {h.runs.length ? h.runs.map((run) => (
            <div key={run.id} className="flex justify-between gap-3 text-[13px]">
              <span className="text-muted">{clock(run.started_at)} · {run.trigger}</span>
              <span className={run.error ? 'text-red' : ''}>{run.error ? run.error : `${run.claimed} claimed · ${run.sent} sent · ${run.failed} failed`}</span>
            </div>
          )) : <Empty title="No runs yet" line="Runs appear once push-dispatcher is deployed and push v2 is switched on." />}
        </Card>
      </section>
      <Card className="flex flex-col gap-2 p-4">
        <CardTitle>Latest failures</CardTitle>
        {h.latest_failures.length ? (
          <table className="w-full text-left text-[13px]">
            <thead className="text-muted"><tr><th className="py-1 font-normal">When</th><th className="font-normal">Type</th><th className="font-normal">Code</th><th className="font-normal">Phone</th><th className="font-normal">Person</th></tr></thead>
            <tbody>
              {h.latest_failures.map((f, i) => (
                <tr key={i} className="border-t border-line align-top">
                  <td className="py-1.5">{age(f.created_at)}</td>
                  <td>{f.type ?? '—'}</td>
                  <td><Pill tone={f.status === 'retry' ? 'amber' : 'red'}>{f.error_code ?? f.status}</Pill></td>
                  <td>{[f.manufacturer, f.device_model].filter(Boolean).join(' ') || f.provider}</td>
                  <td><Link className="text-green-light no-underline hover:underline" href={back('lookup', { user: f.profile_id })}>Look up</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty title="No failures" />}
      </Card>
      <Card className="flex flex-col gap-2 p-4">
        <CardTitle>Devices disabled</CardTitle>
        {h.disabled_devices.length ? h.disabled_devices.map((d) => (
          <div key={d.id} className="flex justify-between gap-3 text-[13px]">
            <span>{[d.manufacturer, d.device_model].filter(Boolean).join(' ') || 'Unknown phone'} · build {d.build ?? '—'}</span>
            <span className="text-muted">{d.disabled_reason} · {age(d.disabled_at)}</span>
          </div>
        )) : <Empty title="None" />}
      </Card>
    </>
  );
}

function PersonSearch({ tab, q, extra }: { tab: string; q?: string; extra?: React.ReactNode }) {
  return (
    <form method="get" action="/notifications" className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="tab" value={tab} />
      <label className="flex flex-col gap-1 text-[12px] text-muted">
        Person (id, phone or email)
        <input name="q" defaultValue={q} className={`${btn.input} w-[320px]`} placeholder="+2547… or name@…" />
      </label>
      {extra}
      <button className={btn.secondary} type="submit">Look up</button>
    </form>
  );
}

async function Lookup({ q, user, canSend }: { q?: string; user?: string; canSend: boolean }) {
  const id = user && UUID.test(user) ? user : q ? await findPerson(q) : null;
  return (
    <>
      <PersonSearch tab="lookup" q={q} />
      {q && !id ? <Empty title="Nobody found" line="Try the full phone number (+254…) or the email." /> : null}
      {id ? <LookupResult id={id} canSend={canSend} /> : null}
    </>
  );
}

async function LookupResult({ id, canSend }: { id: string; canSend: boolean }) {
  const r = await opsPushUser(id);
  if (r.error || !r.data) return <ErrorNote what="this person" error={r.error ?? 'no data'} />;
  const u = r.data;
  return (
    <section className="grid grid-cols-1 gap-3 xl:grid-cols-3">
      <Card className="flex flex-col gap-2 p-4">
        <CardTitle>{u.user?.name ?? 'Unknown'}</CardTitle>
        <span className="text-[12px] text-muted">{id}</span>
        <div className="flex justify-between"><span className="text-muted">Last delivery</span><span>{u.last_delivery ? age(u.last_delivery) : 'never'}</span></div>
        <div className="flex justify-between"><span className="text-muted">Old-build tokens</span><span className="num">{u.legacy_tokens}</span></div>
        <CardTitle>Devices</CardTitle>
        {u.devices.length ? u.devices.map((d) => (
          <div key={d.id} className="flex flex-col gap-1 rounded-[8px] border border-line p-2.5 text-[13px]">
            <div className="flex justify-between gap-2">
              <span>{[d.manufacturer, d.model].filter(Boolean).join(' ') || 'Phone'} · build {d.build ?? '—'}</span>
              {d.disabled_at ? <Pill tone="red">{d.disabled_reason ?? 'disabled'}</Pill> : <Pill tone={d.permission === 'granted' && d.has_token ? 'green' : 'amber'}>{d.permission}{d.has_token ? '' : ', no token'}</Pill>}
            </div>
            <span className="text-muted">Seen {age(d.last_seen_at)} · last success {d.last_success_at ? age(d.last_success_at) : 'never'}</span>
            {canSend && !d.disabled_at && d.has_token ? (
              <form action={sendTest}>
                <input type="hidden" name="user" value={id} />
                <input type="hidden" name="install" value={d.install_id} />
                <button className={btn.secondary} type="submit">Send test</button>
              </form>
            ) : null}
          </div>
        )) : <Empty title="No phone registered" line="They have not opened a push v2 build since signing in." />}
      </Card>
      <Card className="flex flex-col gap-2 p-4 xl:col-span-2">
        <CardTitle>Last 20 notifications</CardTitle>
        {u.notifications.length ? (
          <table className="w-full text-left text-[13px]">
            <thead className="text-muted"><tr><th className="py-1 font-normal">When</th><th className="font-normal">Title</th><th className="font-normal">Channel</th><th className="font-normal">Status</th><th className="font-normal">Opened</th></tr></thead>
            <tbody>
              {u.notifications.map((n) => (
                <tr key={n.id} className="border-t border-line align-top">
                  <td className="py-1.5 whitespace-nowrap">{age(n.created_at)}</td>
                  <td>{n.title}<div className="text-[11px] text-faint">{n.type}</div></td>
                  <td>{n.channel ?? '—'}</td>
                  <td>
                    <Pill tone={n.status === 'delivered' || n.status === 'sent' ? 'green' : n.status === 'failed' ? 'red' : 'grey'}>{n.status ?? n.push_status ?? 'in-app'}</Pill>
                    {n.skip_reason ? <div className="text-[11px] text-faint">{n.skip_reason}</div> : null}
                    {(n.deliveries ?? []).filter((d) => d.error_code).map((d, i) => <div key={i} className="text-[11px] text-red">{d.provider}: {d.error_code}</div>)}
                  </td>
                  <td>{n.opened_at ? age(n.opened_at) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty title="No notifications" />}
      </Card>
    </section>
  );
}

async function Homes({ q, slot }: { q?: string; slot?: string }) {
  const s = SLOTS.includes(slot ?? '') ? slot! : '18:30';
  const id = q ? await findPerson(q) : null;
  const r = id ? await opsHomesDryRun(id, s) : null;
  return (
    <>
      <p className="m-0 text-muted">A dry run: what this person would get in a slot, and why. Nothing is written or sent.</p>
      <PersonSearch tab="homes" q={q} extra={(
        <label className="flex flex-col gap-1 text-[12px] text-muted">
          Slot
          <select name="slot" defaultValue={s} className={btn.input}>{SLOTS.map((x) => <option key={x} value={x}>{x} EAT</option>)}</select>
        </label>
      )} />
      {q && !id ? <Empty title="Nobody found" /> : null}
      {r?.error ? <ErrorNote what="the dry run" error={r.error} /> : null}
      {r?.data ? (
        <Card className="flex flex-col gap-2 p-4">
          {r.data.results.map((res, i) => {
            const send = res.decision === 'send';
            return (
              <div key={i} className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2"><Pill tone={send ? 'green' : 'grey'}>{send ? 'Would send' : 'Would skip'}</Pill><span className="text-muted">{String(res.reason ?? res.type ?? '')}</span></div>
                {send ? <div className="rounded-[8px] border border-line p-3"><div className="font-semibold">{String(res.title)}</div><div className="text-muted">{String(res.body)}</div></div> : null}
                <pre className="m-0 overflow-auto rounded-[8px] bg-raised p-3 text-[12px]">{JSON.stringify(res, null, 2)}</pre>
              </div>
            );
          })}
        </Card>
      ) : null}
    </>
  );
}

async function Templates({ selected, canEdit }: { selected?: string; canEdit: boolean }) {
  const r = await opsNotificationTemplates();
  const list = r.rows;
  const t = list.find((x) => x.key === selected) ?? null;
  return (
    <section className="grid grid-cols-1 gap-3 xl:grid-cols-3">
      <Card className="flex max-h-[720px] flex-col gap-1 overflow-auto p-2">
        {list.map((x) => (
          <Link key={x.key} href={back('templates', { key: x.key })} className={`flex justify-between gap-2 rounded-[6px] px-2.5 py-1.5 no-underline ${x.key === selected ? 'bg-raised text-text' : 'text-muted hover:bg-raised'}`}>
            <span>{x.key}</span><span className="text-[11px] text-faint">v{x.version} · {x.channel ?? '—'}</span>
          </Link>
        ))}
      </Card>
      <Card className="flex flex-col gap-3 p-4 xl:col-span-2">
        {!t ? <Empty title="Pick a template" line="Owner and support can edit. Every save is a new version and goes in the audit log." /> : (
          <form action={saveTemplate} className="flex flex-col gap-3">
            <input type="hidden" name="key" value={t.key} />
            <CardTitle right={<span className="text-[12px] text-faint">v{t.version} · {t.updated_by ?? '—'} · {age(t.updated_at)}</span>}>{t.key}</CardTitle>
            <span className="text-[12px] text-muted">Channel {t.channel ?? '—'} · priority {t.priority ?? '—'} · picture {t.image_key ?? 'listing photo / none'}. Variables look like {'{area}'}; a part whose value is missing is dropped.</span>
            {([
              ['title', 'Title (what today’s triggers use)'], ['body', 'Body'],
              ['title_v2', 'Push v2 title (used when every value is present)'], ['body_v2', 'Push v2 body'],
              ['title_sw', 'Swahili title (ready for later)'], ['body_sw', 'Swahili body'],
            ] as const).map(([f, label]) => (
              <label key={f} className="flex flex-col gap-1 text-[12px] text-muted">
                {label}
                <textarea name={f} defaultValue={(t[f] as string | null) ?? ''} rows={f.startsWith('title') ? 1 : 2} className={btn.input} readOnly={!canEdit} />
              </label>
            ))}
            {canEdit ? <button className={btn.primary} type="submit">Save as version {t.version + 1}</button> : null}
          </form>
        )}
      </Card>
    </section>
  );
}
