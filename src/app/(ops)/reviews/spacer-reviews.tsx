import { revalidatePath } from 'next/cache';
import Link from 'next/link';
import { redirect } from 'next/navigation';

import { DataTable } from '@/components/ops/data-table';
import { Drawer } from '@/components/ops/drawer';
import { Card, Pill, btn } from '@/components/ops/ui';
import { actorOf, opsFor } from '@/lib/ops/auth';
import { age } from '@/lib/ops/format';
import { rpc, sb } from '@/lib/supabase';

/**
 * Spacer reviews moderation (Spacer ratings, 16 Dec 2026). Tenants rate the Spacer on rentals
 * and commercial. The queue is every reported review; Keep / Hide / Remove needs a reason and
 * is written to admin_audit_log by ops_moderate_spacer_review.
 */

type Row = {
  id: string;
  overall: number | null;
  text: string | null;
  status: string;
  stage: string;
  issues: string[] | null;
  compliments: string[] | null;
  reply: string | null;
  booking_id: string;
  spacer_id: string;
  listing_id: string | null;
  moderated_by: string | null;
  moderation_reason: string | null;
  created_at: string;
  spacer: { full_name: string | null } | null;
  tenant: { full_name: string | null } | null;
};

type Report = { id: string; review_id: string; reason: string; detail: string | null; status: string; created_at: string };

const SELECT =
  'select=id,overall,text,status,stage,issues,compliments,reply,booking_id,spacer_id,listing_id,moderated_by,moderation_reason,created_at,spacer:profiles!spacer_reviews_spacer_id_fkey(full_name),tenant:profiles!spacer_reviews_tenant_id_fkey(full_name)';

const label = (k: string) => k.replace(/_/g, ' ');

export async function SpacerReviews({ tab, openId, done, error }: { tab: 'spacer' | 'spacer_all'; openId?: string; done?: string; error?: string }) {
  const reported = await sb<Report>('spacer_review_reports', { query: 'select=id,review_id,reason,detail,status,created_at&status=eq.open&order=created_at.asc&limit=200' });
  const reportedIds = [...new Set(reported.rows.map((r) => r.review_id))];
  const list =
    tab === 'spacer'
      ? reportedIds.length
        ? await sb<Row>('spacer_reviews', { query: `${SELECT}&id=in.(${reportedIds.join(',')})&order=created_at.asc` })
        : { rows: [] as Row[] }
      : await sb<Row>('spacer_reviews', { query: `${SELECT}&overall=not.is.null&order=created_at.desc&limit=100` });
  const open = openId
    ? list.rows.find((r) => r.id === openId) ?? (await sb<Row>('spacer_reviews', { query: `${SELECT}&id=eq.${encodeURIComponent(openId)}` })).rows[0]
    : null;
  const openReports = open ? (await sb<Report>('spacer_review_reports', { query: `select=id,review_id,reason,detail,status,created_at&review_id=eq.${open.id}&order=created_at.asc` })).rows : [];

  async function moderate(formData: FormData) {
    'use server';
    const ops = await opsFor(['verifier', 'support']);
    const id = String(formData.get('id') ?? '');
    const action = String(formData.get('action') ?? '');
    const reason = String(formData.get('reason') ?? '').trim();
    const back = String(formData.get('tab') ?? 'spacer');
    if (reason.length < 3) redirect(`/reviews?tab=${back}&open=${id}&error=${encodeURIComponent('Every action needs a reason.')}`);
    const res = await rpc('ops_moderate_spacer_review', { p_review: id, p_action: action, p_reason: reason, p_actor: actorOf(ops) });
    if (res.error) redirect(`/reviews?tab=${back}&open=${id}&error=${encodeURIComponent(res.error)}`);
    revalidatePath('/reviews');
    redirect(`/reviews?tab=${back}&done=1`);
  }

  return (
    <>
      <div className="flex flex-col gap-3.5 px-4 pb-5 md:px-7">
        {done ? <p className="m-0 rounded-[8px] bg-green-soft px-3 py-2 text-green-light">Saved and written to the audit log.</p> : null}
        {error ? <p role="alert" className="m-0 rounded-[8px] bg-red-soft px-3 py-2 text-red">{error}</p> : null}
        <p className="m-0 text-muted">
          {tab === 'spacer'
            ? `${reportedIds.length} reported Spacer review${reportedIds.length === 1 ? '' : 's'} waiting. Oldest first.`
            : 'Latest tenant reviews of Spacers (rentals and commercial).'}
        </p>
        <DataTable
          rows={list.rows}
          rowKey={(r) => r.id}
          activeKey={openId}
          rowHref={(r) => `/reviews?tab=${tab}&open=${r.id}`}
          empty={tab === 'spacer' ? 'Nothing reported. 🎉' : 'No Spacer reviews yet.'}
          columns={[
            { key: 'stars', label: 'Rating', width: '90px', render: (r) => <span className={Number(r.overall) <= 2 ? 'text-red' : 'text-amber'}>{'★'.repeat(Number(r.overall ?? 0))}</span> },
            { key: 'spacer', label: 'Spacer', width: '1.1fr', render: (r) => r.spacer?.full_name ?? '—' },
            { key: 'text', label: 'Review', width: '2fr', render: (r) => <span className="text-muted">{r.text ?? ''}</span> },
            { key: 'status', label: 'Status', width: '100px', render: (r) => <Pill tone={r.status === 'published' ? 'green' : 'grey'}>{r.status}</Pill> },
            {
              key: 'reports',
              label: 'Reports',
              width: '80px',
              render: (r) => {
                const n = reported.rows.filter((x) => x.review_id === r.id).length;
                return n ? <Pill tone="red">{n}</Pill> : <span className="text-muted">—</span>;
              },
            },
            { key: 'when', label: 'When', width: '70px', render: (r) => age(r.created_at) },
          ]}
        />
      </div>
      {open ? (
        <Drawer title="Spacer review" closeHref={`/reviews?tab=${tab}`}>
          <div className="flex flex-wrap gap-1.5">
            {open.overall ? <Pill tone="amber">{'★'.repeat(open.overall)}</Pill> : null}
            <Pill tone={open.status === 'published' ? 'green' : 'grey'}>{open.status}</Pill>
            <Pill>{open.stage}</Pill>
            {(open.compliments ?? []).map((c) => (
              <Pill key={c} tone="green">
                {label(c)}
              </Pill>
            ))}
          </div>
          <Card className="p-3.5 leading-normal">
            {open.tenant?.full_name ?? 'A tenant'} on {open.spacer?.full_name ?? 'the Spacer'}: {open.text ? `“${open.text}”` : 'no written review.'}
          </Card>
          {open.issues?.length ? <Card className="p-3.5 leading-normal text-red">Private “what went wrong”: {open.issues.map(label).join(', ')}</Card> : null}
          {open.reply ? <Card className="p-3.5 leading-normal text-muted">Spacer’s reply: “{open.reply}”</Card> : null}
          {open.moderated_by ? (
            <Card className="p-3.5 leading-normal text-muted">
              Last decision by {open.moderated_by}: {open.moderation_reason}
            </Card>
          ) : null}
          {openReports.length ? (
            <Card className="flex flex-col gap-1 p-3.5">
              <span className="font-semibold">Reports</span>
              {openReports.map((x) => (
                <span key={x.id} className="text-muted">
                  {label(x.reason)}
                  {x.detail ? ` · “${x.detail}”` : ''} · {x.status} · {age(x.created_at)} ago
                </span>
              ))}
            </Card>
          ) : null}
          <Link href={`/people?open=${open.spacer_id}`} className="text-green-light no-underline hover:underline">
            Open the Spacer →
          </Link>
          <form action={moderate} className="flex flex-col gap-2">
            <input type="hidden" name="id" value={open.id} />
            <input type="hidden" name="tab" value={tab} />
            <input name="reason" required minLength={3} placeholder="Reason (required)" className={btn.input} />
            <div className="flex flex-wrap gap-2">
              <button type="submit" name="action" value="keep" className={btn.secondary}>
                Keep
              </button>
              <button type="submit" name="action" value="hide" className={btn.secondary}>
                Hide
              </button>
              <button type="submit" name="action" value="remove" className={btn.danger}>
                Remove
              </button>
            </div>
          </form>
        </Drawer>
      ) : null}
    </>
  );
}
