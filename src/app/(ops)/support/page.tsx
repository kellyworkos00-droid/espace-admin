import { revalidatePath } from 'next/cache';
import Link from 'next/link';
import { redirect } from 'next/navigation';

import { DataTable, SearchForm } from '@/components/ops/data-table';
import { Drawer } from '@/components/ops/drawer';
import { PageHeader } from '@/components/ops/frame';
import { Card, Pill, Tabs, btn } from '@/components/ops/ui';
import { actorOf, opsFor, requireOps } from '@/lib/ops/auth';
import { audit } from '@/lib/ops/data';
import { age, waitTone } from '@/lib/ops/format';
import { signedUrls } from '@/lib/queries';
import { sb } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

type Ticket = { id: string; profile_id: string | null; contact_phone: string | null; contact_email: string | null; issues: string[] | null; description: string | null; screenshot_paths: string[] | null; app_version: string | null; platform: string | null; status: string; admin_note: string | null; created_at: string; resolved_at: string | null; profiles?: { full_name: string | null; email: string | null } | null };
type Deletion = { id: string; requested_email: string | null; reason: string | null; status: string; requested_at: string };

const TABS = [
  ['open', 'Open', 'status=in.(open,in_progress)'],
  ['resolved', 'Resolved', 'status=in.(resolved,closed)'],
  ['privacy', 'Privacy requests', ''],
] as const;

/** Support inbox (panel spec §4.7) with SLA timers and privacy requests. */
export default async function SupportPage({ searchParams }: { searchParams: Promise<{ tab?: string; open?: string; q?: string; done?: string }> }) {
  await requireOps('/support', ['support']);
  const params = await searchParams;
  const tab = TABS.some(([k]) => k === params.tab) ? params.tab! : 'open';
  const q = (params.q ?? '').trim();
  const filter = TABS.find(([k]) => k === tab)![2];
  const [tickets, deletions] = await Promise.all([
    tab === 'privacy' ? Promise.resolve({ rows: [] as Ticket[], total: 0, error: null }) : sb<Ticket>('support_tickets', { query: `select=*,profiles(full_name,email)&${filter}&order=created_at.desc&limit=100${q ? `&description=ilike.*${encodeURIComponent(q)}*` : ''}` }),
    sb<Deletion>('account_deletion_requests', { query: 'select=id,requested_email,reason,status,requested_at&order=requested_at.desc&limit=100' }),
  ]);
  const open = params.open ? tickets.rows.find((t) => t.id === params.open) : null;
  const shots = open?.screenshot_paths?.length ? [...(await signedUrls('support-screenshots', open.screenshot_paths, 300)).values()] : [];

  async function setStatus(formData: FormData) {
    'use server';
    const ops = await opsFor(['support']);
    const id = String(formData.get('id') ?? '');
    const status = String(formData.get('status') ?? '');
    const note = String(formData.get('note') ?? '').trim();
    if (!['open', 'in_progress', 'resolved', 'closed'].includes(status)) redirect('/support');
    await sb('support_tickets', { query: `id=eq.${encodeURIComponent(id)}`, method: 'PATCH', body: { status, admin_note: note || null, resolved_at: status === 'resolved' || status === 'closed' ? new Date().toISOString() : null } });
    await audit(actorOf(ops), 'support_ticket_status', { ticket: id, status, note });
    revalidatePath('/support');
    redirect(`/support?tab=${tab}&done=1`);
  }

  const openCount = (await sb('support_tickets', { query: 'select=id&status=in.(open,in_progress)&limit=1', count: true })).total ?? 0;
  const pendingPrivacy = deletions.rows.filter((d) => d.status === 'pending').length;

  return (
    <>
      <PageHeader crumb="Today" title="Support">
        <Link href="/messages" className={btn.secondary + ' py-[7px]'}>
          Chat moderation
        </Link>
        <SearchForm action="/support" q={q} placeholder="Search tickets" hidden={{ tab }} />
      </PageHeader>
      <div className="flex flex-col gap-3.5 px-4 py-5 md:px-7">
        <Tabs
          label="Inbox"
          items={TABS.map(([k, l]) => ({ href: `/support?tab=${k}`, label: l, count: k === 'open' ? openCount : k === 'privacy' ? pendingPrivacy : null, active: tab === k }))}
        />
        {params.done ? <p className="m-0 rounded-[8px] bg-green-soft px-3 py-2 text-green-light">Saved and written to the audit log.</p> : null}
        {tab === 'privacy' ? (
          <DataTable
            rows={deletions.rows}
            rowKey={(d) => d.id}
            rowHref={() => '/support?tab=privacy'}
            empty="No privacy requests."
            columns={[
              { key: 'who', label: 'Who', render: (d) => d.requested_email ?? '—' },
              { key: 'what', label: 'Request', render: () => 'Delete account' },
              { key: 'why', label: 'Reason', render: (d) => d.reason ?? '—' },
              { key: 'when', label: 'Asked', width: '90px', render: (d) => `${age(d.requested_at)} ago` },
              { key: 'deadline', label: 'Legal deadline', width: '140px', render: (d) => {
                const days = 30 - Math.floor((Date.now() - new Date(d.requested_at).getTime()) / 86400000);
                return d.status === 'pending' ? <Pill tone={days < 7 ? 'red' : 'amber'}>{days} days left</Pill> : <Pill tone="green">{d.status}</Pill>;
              } },
            ]}
          />
        ) : (
          <DataTable
            rows={tickets.rows}
            rowKey={(t) => t.id}
            activeKey={params.open}
            rowHref={(t) => `/support?tab=${tab}&open=${t.id}${q ? `&q=${encodeURIComponent(q)}` : ''}`}
            empty={tab === 'open' ? 'Inbox zero. Nice work.' : 'Nothing here.'}
            columns={[
              { key: 'who', label: 'From', width: '1.2fr', render: (t) => t.profiles?.full_name ?? t.contact_email ?? t.contact_phone ?? 'Someone' },
              { key: 'topic', label: 'Topic', width: '1.2fr', render: (t) => (t.issues ?? []).join(', ').replace(/_/g, ' ') || 'Other' },
              { key: 'what', label: 'Message', width: '2fr', render: (t) => <span className="text-muted">{t.description ?? ''}</span> },
              { key: 'sla', label: 'Waiting', width: '100px', render: (t) => {
                const tone = waitTone(t.created_at);
                return t.status === 'open' || t.status === 'in_progress' ? <Pill tone={tone === 'red' ? 'red' : tone === 'amber' ? 'amber' : 'grey'}>{age(t.created_at)}</Pill> : <span className="text-muted">{age(t.resolved_at)} ago</span>;
              } },
              { key: 'status', label: 'Status', width: '110px', render: (t) => <Pill tone={t.status === 'open' ? 'amber' : t.status === 'in_progress' ? 'ink' : 'green'}>{t.status.replace('_', ' ')}</Pill> },
            ]}
          />
        )}
      </div>
      {open ? (
        <Drawer title="Support ticket" closeHref={`/support?tab=${tab}`}>
          <div className="flex flex-col gap-1 text-muted">
            <span className="text-text">{open.profiles?.full_name ?? 'Someone'}</span>
            <span>{[open.contact_email ?? open.profiles?.email, open.contact_phone].filter(Boolean).join(' · ')}</span>
            <span>
              {open.platform ?? ''} {open.app_version ? `· app ${open.app_version}` : ''} · {age(open.created_at)} ago
            </span>
          </div>
          <Card className="p-3.5 leading-normal">{open.description ?? 'No message.'}</Card>
          {shots.length ? (
            <div className="grid grid-cols-3 gap-2">
              {shots.map((s) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={s} src={s} alt="Screenshot" className="aspect-[0.6] w-full rounded-[8px] object-cover" />
              ))}
            </div>
          ) : null}
          {open.profile_id ? (
            <Link href={`/people?open=${open.profile_id}`} className="text-green-light no-underline hover:underline">
              Open their profile →
            </Link>
          ) : null}
          <form action={setStatus} className="flex flex-col gap-2">
            <input type="hidden" name="id" value={open.id} />
            <textarea name="note" defaultValue={open.admin_note ?? ''} placeholder="Note (what you did)" className={btn.input + ' min-h-20'} />
            <div className="flex flex-wrap gap-2">
              <button type="submit" name="status" value="in_progress" className={btn.secondary}>
                In progress
              </button>
              <button type="submit" name="status" value="resolved" className={btn.primary}>
                Resolve
              </button>
              <button type="submit" name="status" value="open" className={btn.secondary}>
                Reopen
              </button>
            </div>
          </form>
        </Drawer>
      ) : null}
    </>
  );
}
