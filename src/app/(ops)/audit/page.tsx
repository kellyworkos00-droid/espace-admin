import { DataTable, SearchForm } from '@/components/ops/data-table';
import { Drawer } from '@/components/ops/drawer';
import { PageHeader } from '@/components/ops/frame';
import { Card } from '@/components/ops/ui';
import { requireOps } from '@/lib/ops/auth';
import { sb } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

type Row = { id: number; created_at: string; actor: string; action: string; detail: Record<string, unknown> | null };
const PAGE = 50;

/** Audit log: every admin action, newest first. Read-only. */
export default async function AuditPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string; open?: string }> }) {
  await requireOps('/audit', ['finance']);
  const params = await searchParams;
  const q = (params.q ?? '').trim();
  const page = Math.max(0, Number(params.page ?? 0) || 0);
  const list = await sb<Row>('admin_audit_log', {
    query: `select=id,created_at,actor,action,detail${q ? `&or=(actor.ilike.*${encodeURIComponent(q)}*,action.ilike.*${encodeURIComponent(q)}*)` : ''}&order=created_at.desc&limit=${PAGE}&offset=${page * PAGE}`,
    count: true,
  });
  const open = params.open ? list.rows.find((r) => String(r.id) === params.open) : null;
  const base = (extra = '') => `/audit?${q ? `q=${encodeURIComponent(q)}&` : ''}${page ? `page=${page}&` : ''}${extra}`;
  return (
    <>
      <PageHeader crumb="Insights" title="Audit log">
        <SearchForm action="/audit" q={q} placeholder="Actor or action" />
      </PageHeader>
      <div className="flex flex-col gap-3.5 px-4 py-5 md:px-7">
        <p className="m-0 text-muted">Every admin action: who, what, when and the reason. Read-only; nothing here can be edited or deleted.</p>
        <DataTable
          rows={list.rows}
          rowKey={(r) => String(r.id)}
          activeKey={params.open}
          rowHref={(r) => base(`open=${r.id}`)}
          empty="No entries."
          page={page}
          pageSize={PAGE}
          total={list.total}
          pageHref={(p) => `/audit?${q ? `q=${encodeURIComponent(q)}&` : ''}page=${p}`}
          columns={[
            { key: 'when', label: 'When (EAT)', width: '150px', render: (r) => new Date(r.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Nairobi' }) },
            { key: 'who', label: 'Who', width: '1.4fr', render: (r) => r.actor },
            { key: 'what', label: 'What', width: '1.2fr', render: (r) => r.action.replace(/_/g, ' ') },
            { key: 'why', label: 'Reason', width: '1.6fr', render: (r) => <span className="text-muted">{String(r.detail?.reason ?? r.detail?.note ?? '')}</span> },
          ]}
        />
      </div>
      {open ? (
        <Drawer title={open.action.replace(/_/g, ' ')} closeHref={base()}>
          <span className="text-muted">
            {open.actor} · {new Date(open.created_at).toLocaleString('en-GB', { timeZone: 'Africa/Nairobi' })} EAT
          </span>
          <Card className="overflow-x-auto p-3.5">
            <pre className="num m-0 text-[12px] whitespace-pre-wrap text-muted">{JSON.stringify(open.detail, null, 2)}</pre>
          </Card>
        </Drawer>
      ) : null}
    </>
  );
}
