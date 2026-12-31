import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { DataTable, SearchForm } from '@/components/ops/data-table';
import { Drawer } from '@/components/ops/drawer';
import { SpacerPanel, type SpacerDetail } from '@/components/ops/spacer-panel';
import { PageHeader } from '@/components/ops/frame';
import { Card, MoneyRow, Pill, Tabs, btn } from '@/components/ops/ui';
import { actorOf, opsFor, requireOps } from '@/lib/ops/auth';
import { audit } from '@/lib/ops/data';
import { age, kes, roleLabel } from '@/lib/ops/format';
import { verificationLabel, verificationTone } from '@/lib/ops/verification-status';
import { rpc, sb } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

type Person = {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  role: string | null;
  spacer_kind: string | null;
  host_type: string | null;
  id_status: string | null;
  kyc_status: string | null;
  /** The one status (none | pending | approved | rejected), shown with the console's words. */
  verification_status: string | null;
  is_internal: boolean | null;
  payout_phone: string | null;
  payout_name: string | null;
  payout_updated_at: string | null;
  created_at: string;
  deleted_at: string | null;
};

const TABS = [
  ['all', 'Everyone', ''],
  ['spacers', 'Spacers', 'or=(spacer_kind.not.is.null,role.eq.lister)'],
  ['unverified', 'Spacers, ID not verified', 'spacer_kind=not.is.null&verification_status=neq.approved'],
  ['internal', 'Internal', 'is_internal=is.true'],
] as const;
const PAGE = 30;
const SELECT = 'select=id,full_name,email,phone,role,spacer_kind,host_type,id_status,kyc_status,verification_status,is_internal,payout_phone,payout_name,payout_updated_at,created_at,deleted_at';

const mask = (p: string | null) => (p && p.length > 6 ? `${p.slice(0, 4)} ••• ${p.slice(-3)}` : (p ?? '—'));

/** People (panel spec §4.6): table + profile drawer. Each action needs a reason and is logged. */
export default async function PeoplePage({ searchParams }: { searchParams: Promise<{ tab?: string; open?: string; q?: string; page?: string }> }) {
  await requireOps('/people');
  const params = await searchParams;
  const tab = TABS.some(([k]) => k === params.tab) ? params.tab! : 'all';
  const page = Math.max(0, Number(params.page ?? 0) || 0);
  const q = (params.q ?? '').trim();
  const filter = TABS.find(([k]) => k === tab)![2];
  const list = await sb<Person>('profiles', {
    query: `${SELECT}&deleted_at=is.null${filter ? `&${filter}` : ''}${q ? `&or=(full_name.ilike.*${encodeURIComponent(q)}*,email.ilike.*${encodeURIComponent(q)}*,phone.ilike.*${encodeURIComponent(q)}*)` : ''}&order=created_at.desc&limit=${PAGE}&offset=${page * PAGE}`,
    count: true,
  });
  const open = params.open ? (await sb<Person>('profiles', { query: `${SELECT}&id=eq.${encodeURIComponent(params.open)}` })).rows[0] : null;
  const [listings, bookings, wallet, verifs] = open
    ? await Promise.all([
        sb('listings', { query: `select=id&owner_profile_id=eq.${open.id}&limit=1`, count: true }),
        sb('bookings', { query: `select=id&guest_profile_id=eq.${open.id}&limit=1`, count: true }),
        rpc<{ available_kes: number; reason_if_not: string | null }>('get_wallet_summary', { p_profile: open.id }),
        sb<{ status: string; decided_at: string | null; reject_reason_code: string | null }>('id_verifications', { query: `select=status,decided_at,reject_reason_code&user_id=eq.${open.id}&order=created_at.desc&limit=3` }),
      ])
    : [null, null, null, null];
  // Spacer ratings: the reputation block for anyone with a listing.
  const spacer = open && (listings?.total ?? 0) > 0 ? await rpc<SpacerDetail>('ops_spacer_detail', { p_spacer: open.id }) : null;
  const base = (extra = '') => `/people?tab=${tab}${q ? `&q=${encodeURIComponent(q)}` : ''}${page ? `&page=${page}` : ''}${extra}`;

  async function markInternal(formData: FormData) {
    'use server';
    const ops = await opsFor(['support', 'verifier', 'finance']);
    const id = String(formData.get('id') ?? '');
    const value = formData.get('value') === 'true';
    const reason = String(formData.get('reason') ?? '').trim();
    if (!reason) redirect(`/people?open=${id}`);
    await sb('profiles', { query: `id=eq.${encodeURIComponent(id)}`, method: 'PATCH', body: { is_internal: value } });
    await audit(actorOf(ops), value ? 'person_marked_internal' : 'person_unmarked_internal', { profile: id, reason });
    revalidatePath('/people');
    redirect(`/people?open=${id}`);
  }

  async function correctCount(formData: FormData) {
    'use server';
    const ops = await opsFor(['support', 'finance']);
    const id = String(formData.get('id') ?? '');
    const kind = String(formData.get('kind') ?? '');
    const delta = Math.trunc(Number(formData.get('delta') ?? 0));
    const reason = String(formData.get('reason') ?? '').trim();
    if (!['move_ins', 'stays_hosted'].includes(kind) || !delta || reason.length < 5) redirect(`/people?open=${id}`);
    // ops_correct_spacer_count writes the correction and the admin_audit_log row itself.
    await rpc('ops_correct_spacer_count', { p_spacer: id, p_kind: kind, p_delta: delta, p_reason: reason, p_actor: actorOf(ops) });
    revalidatePath('/people');
    redirect(`/people?open=${id}`);
  }

  async function setFault(formData: FormData) {
    'use server';
    const ops = await opsFor(['support', 'finance']);
    const id = String(formData.get('id') ?? '');
    const booking = String(formData.get('booking') ?? '').trim();
    const code = String(formData.get('code') ?? '');
    const reason = String(formData.get('reason') ?? '').trim();
    if (!/^[0-9a-f-]{36}$/i.test(booking) || !['spacer_fault', 'landlord_withdrew', 'tenant_fault', 'no_fault'].includes(code) || reason.length < 3) redirect(`/people?open=${id}`);
    // ops_set_booking_fault writes booking_faults and the admin_audit_log row.
    await rpc('ops_set_booking_fault', { p_booking: booking, p_code: code, p_reason: reason, p_actor: actorOf(ops) });
    revalidatePath('/people');
    redirect(`/people?open=${id}`);
  }

  return (
    <>
      <PageHeader crumb="Marketplace" title="People">
        <SearchForm action="/people" q={q} placeholder="Name, phone or email" hidden={{ tab }} />
      </PageHeader>
      <div className="flex flex-col gap-3.5 px-4 py-5 md:px-7">
        <Tabs label="Filter" items={TABS.map(([k, l]) => ({ href: `/people?tab=${k}`, label: l, active: tab === k }))} />
        <DataTable
          rows={list.rows}
          rowKey={(r) => r.id}
          activeKey={params.open}
          rowHref={(r) => base(`&open=${r.id}`)}
          empty="No one here."
          page={page}
          pageSize={PAGE}
          total={list.total}
          pageHref={(p) => `/people?tab=${tab}${q ? `&q=${encodeURIComponent(q)}` : ''}&page=${p}`}
          columns={[
            { key: 'name', label: 'Name', width: '1.3fr', render: (r) => r.full_name ?? '—' },
            { key: 'email', label: 'Email', width: '1.4fr', render: (r) => <span className="text-muted">{r.email ?? '—'}</span> },
            { key: 'role', label: 'Role', width: '130px', render: (r) => roleLabel(r.spacer_kind ?? r.host_type ?? r.role) },
            { key: 'id', label: 'ID', width: '120px', render: (r) => <Pill tone={verificationTone(r.verification_status)}>{verificationLabel(r.verification_status)}</Pill> },
            { key: 'joined', label: 'Joined', width: '80px', render: (r) => `${age(r.created_at)}` },
          ]}
        />
      </div>
      {open ? (
        <Drawer title={open.full_name ?? 'Person'} closeHref={base()}>
          <div className="flex flex-wrap gap-1.5">
            <Pill tone="ink">{roleLabel(open.spacer_kind ?? open.host_type ?? open.role)}</Pill>
            <Pill tone={verificationTone(open.verification_status)}>ID: {verificationLabel(open.verification_status)}</Pill>
            {open.is_internal ? <Pill tone="grey">Internal</Pill> : null}
          </div>
          <Card className="num flex flex-col gap-2 p-3.5">
            <MoneyRow label="Email" value={open.email ?? '—'} />
            <MoneyRow label="Phone" value={mask(open.phone)} />
            <MoneyRow label="Payout number" value={`${mask(open.payout_phone)}${open.payout_updated_at ? ` · ${age(open.payout_updated_at)} old` : ''}`} />
            <MoneyRow label="Payout name" value={open.payout_name ?? '—'} />
            <MoneyRow label="Listings" value={listings?.total ?? 0} />
            <MoneyRow label="Bookings as guest" value={bookings?.total ?? 0} />
            <MoneyRow
              label="Wallet available"
              value={wallet?.error ? 'Unavailable (get_wallet_summary bug, reported)' : kes(wallet?.data?.available_kes ?? 0)}
              tone={wallet?.error ? 'amber' : undefined}
            />
          </Card>
          <Card className="flex flex-col gap-1.5 p-3.5">
            <span className="font-semibold">Verification history</span>
            {(verifs?.rows ?? []).length === 0 ? <span className="text-muted">No ID submitted.</span> : null}
            {(verifs?.rows ?? []).map((v, i) => (
              <span key={i} className="text-muted">
                {v.status}
                {v.reject_reason_code ? ` · ${v.reject_reason_code.replace(/_/g, ' ')}` : ''}
                {v.decided_at ? ` · ${age(v.decided_at)} ago` : ''}
              </span>
            ))}
          </Card>
          {spacer?.data ? <SpacerPanel detail={spacer.data} spacerId={open.id} correct={correctCount} setFault={setFault} /> : null}
          <form action={markInternal} className="flex flex-col gap-2">
            <input type="hidden" name="id" value={open.id} />
            <input type="hidden" name="value" value={open.is_internal ? 'false' : 'true'} />
            <input name="reason" required placeholder="Reason (required)" className={btn.input} />
            <button type="submit" className={btn.secondary}>
              {open.is_internal ? 'Unmark internal' : 'Mark internal (excluded from metrics)'}
            </button>
          </form>
        </Drawer>
      ) : null}
    </>
  );
}
