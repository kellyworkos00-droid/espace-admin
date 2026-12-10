import { DataTable, SearchForm } from '@/components/ops/data-table';
import { Drawer } from '@/components/ops/drawer';
import { PageHeader } from '@/components/ops/frame';
import { Card, MoneyRow, Pill, Tabs } from '@/components/ops/ui';
import { requireOps } from '@/lib/ops/auth';
import { opsSearch } from '@/lib/ops/data';
import { clock, kes, signed } from '@/lib/ops/format';
import { sb } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

type Booking = {
  id: string;
  listing_id: string;
  status: string | null;
  payment_status: string | null;
  money_state: string | null;
  check_in_date: string | null;
  check_out_date: string | null;
  move_in_date: string | null;
  created_at: string;
  fee_base_amount: number | null;
  service_fee_amount: number | null;
  host_fee_amount: number | null;
  host_payout_amount: number | null;
  platform_revenue_amount: number | null;
  deposit_kes: number | null;
  checkout_id: string | null;
  listings: { title: string; listing_category: string | null } | null;
  guest: { full_name: string | null } | null;
  host: { full_name: string | null } | null;
};

const TABS = [
  ['all', 'All', ''],
  ['held', 'In escrow', 'payment_status=eq.held'],
  ['released', 'Released', 'payment_status=eq.released'],
  ['refunded', 'Refunded', 'payment_status=eq.refunded'],
  ['requests', 'Requests', 'request_status=eq.pending'],
] as const;
const PAGE = 30;
const SELECT = 'select=id,listing_id,status,payment_status,money_state,check_in_date,check_out_date,move_in_date,created_at,fee_base_amount,service_fee_amount,host_fee_amount,host_payout_amount,platform_revenue_amount,deposit_kes,checkout_id,listings(title,listing_category),guest:profiles!bookings_guest_profile_id_fkey(full_name),host:profiles!bookings_host_profile_id_fkey(full_name)';

/** Bookings (panel spec §4.2): table + drawer with timeline, fee snapshot, ledger (sums to 0), eConfirm refs. */
export default async function BookingsPage({ searchParams }: { searchParams: Promise<{ tab?: string; open?: string; q?: string; page?: string }> }) {
  await requireOps('/bookings', ['finance', 'support']);
  const params = await searchParams;
  const tab = TABS.some(([k]) => k === params.tab) ? params.tab! : 'all';
  const page = Math.max(0, Number(params.page ?? 0) || 0);
  const q = (params.q ?? '').trim();
  const filter = TABS.find(([k]) => k === tab)![2];
  let ids: string[] | null = null;
  if (q) ids = ((await opsSearch(q)).data?.bookings ?? []).map((b) => b.id);
  const list = await sb<Booking>('bookings', {
    query: `${SELECT}${filter ? `&${filter}` : ''}${ids ? `&id=in.(${ids.length ? ids.join(',') : '00000000-0000-0000-0000-000000000000'})` : ''}&order=created_at.desc&limit=${PAGE}&offset=${page * PAGE}`,
    count: true,
  });
  const openId = params.open ?? null;
  const [one, events, ledger, intents] = openId
    ? await Promise.all([
        sb<Booking>('bookings', { query: `${SELECT}&id=eq.${encodeURIComponent(openId)}` }),
        sb<{ event: string; from_state: string | null; to_state: string | null; at: string }>('booking_events', { query: `select=event,from_state,to_state,at&booking_id=eq.${encodeURIComponent(openId)}&order=at` }),
        sb<{ amount: number; ledger_accounts: { owner_type: string } | null; ledger_transactions: { type: string } | null }>('ledger_entries', { query: `select=amount,ledger_accounts(owner_type),ledger_transactions(type)&booking_id=eq.${encodeURIComponent(openId)}&order=created_at` }),
        sb<{ provider_txn_id: string | null; confirmation_code: string | null; status: string }>('payment_intents', { query: `select=provider_txn_id,confirmation_code,status&checkout_id=eq.${encodeURIComponent((await sb<{ checkout_id: string }>('bookings', { query: `select=checkout_id&id=eq.${encodeURIComponent(openId)}` })).rows[0]?.checkout_id ?? '00000000-0000-0000-0000-000000000000')}` }),
      ])
    : [null, null, null, null];
  const b = one?.rows[0];
  const sum = (ledger?.rows ?? []).reduce((s, e) => s + Number(e.amount), 0);
  const base = (extra = '') => `/bookings?tab=${tab}${q ? `&q=${encodeURIComponent(q)}` : ''}${page ? `&page=${page}` : ''}${extra}`;

  return (
    <>
      <PageHeader crumb="Marketplace" title="Bookings">
        <SearchForm action="/bookings" q={q} placeholder="Booking ID or M-Pesa code" hidden={{ tab }} />
      </PageHeader>
      <div className="flex flex-col gap-3.5 px-4 py-5 md:px-7">
        <Tabs label="Filter" items={TABS.map(([k, l]) => ({ href: `/bookings?tab=${k}`, label: l, active: tab === k }))} />
        <DataTable
          rows={list.rows}
          rowKey={(r) => r.id}
          activeKey={openId}
          rowHref={(r) => base(`&open=${r.id}`)}
          empty={q ? 'No booking matches.' : 'No bookings here.'}
          page={page}
          pageSize={PAGE}
          total={list.total}
          pageHref={(p) => `/bookings?tab=${tab}${q ? `&q=${encodeURIComponent(q)}` : ''}&page=${p}`}
          columns={[
            { key: 'id', label: 'Booking', width: '110px', render: (r) => `#${r.id.slice(0, 8).toUpperCase()}` },
            { key: 'listing', label: 'Listing', width: '1.6fr', render: (r) => r.listings?.title ?? r.listing_id },
            { key: 'guest', label: 'Guest', render: (r) => r.guest?.full_name ?? '—' },
            { key: 'dates', label: 'Dates', render: (r) => (r.check_in_date ? `${r.check_in_date} → ${r.check_out_date ?? ''}` : r.move_in_date ? `Move-in ${r.move_in_date}` : '—') },
            { key: 'money', label: 'Money', width: '140px', render: (r) => <Pill tone={r.payment_status === 'held' ? 'amber' : r.payment_status === 'released' ? 'green' : r.payment_status === 'refunded' ? 'red' : 'grey'}>{(r.money_state ?? r.payment_status ?? 'pending').replace(/_/g, ' ')}</Pill> },
            { key: 'when', label: 'Created', width: '80px', render: (r) => clock(r.created_at) },
          ]}
        />
      </div>
      {b ? (
        <Drawer title={`Booking #${b.id.slice(0, 8).toUpperCase()}`} closeHref={base()}>
          <div className="flex flex-col gap-1 text-muted">
            <span className="text-text">{b.listings?.title}</span>
            <span>
              {b.guest?.full_name ?? 'Guest'} · Spacer {b.host?.full_name ?? '—'}
            </span>
          </div>
          <Card className="num flex flex-col gap-2 p-3.5">
            <span className="font-semibold">Money (fee snapshot)</span>
            <MoneyRow label="Base (rent or nights)" value={kes(b.fee_base_amount)} />
            {b.deposit_kes ? <MoneyRow label="Deposit" value={kes(b.deposit_kes)} /> : null}
            <MoneyRow label="Guest service fee" value={kes(b.service_fee_amount)} />
            <MoneyRow label="Host fee" value={kes(b.host_fee_amount)} />
            <MoneyRow label="Spacer payout" value={kes(b.host_payout_amount)} />
            <MoneyRow border strong label="E-Space revenue" value={kes(b.platform_revenue_amount)} />
          </Card>
          <Card className="num flex flex-col gap-2 p-3.5">
            <span className="font-semibold">Ledger for this booking</span>
            {(ledger?.rows ?? []).length === 0 ? <span className="text-muted">No ledger entries yet.</span> : null}
            {(ledger?.rows ?? []).map((e, i) => (
              <MoneyRow key={i} label={`${e.ledger_transactions?.type?.replace(/_/g, ' ')} · ${e.ledger_accounts?.owner_type?.replace(/_/g, ' ')}`} value={signed(e.amount)} />
            ))}
            {(ledger?.rows ?? []).length ? <MoneyRow border strong label="Sum" value={`${signed(sum)} ${sum === 0 ? '✓' : '✗'}`} tone={sum === 0 ? 'green' : 'red'} /> : null}
          </Card>
          <Card className="flex flex-col gap-2 p-3.5">
            <span className="font-semibold">Timeline (EAT)</span>
            {(events?.rows ?? []).length === 0 ? <span className="text-muted">No events recorded.</span> : null}
            {(events?.rows ?? []).map((e, i) => (
              <div key={i} className="num flex gap-2.5">
                <span className="w-[86px] shrink-0 text-faint">{new Date(e.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Nairobi' })}</span>
                <span>
                  {e.event.replace(/_/g, ' ')}
                  {e.to_state ? <span className="text-muted"> → {e.to_state.replace(/_/g, ' ')}</span> : null}
                </span>
              </div>
            ))}
          </Card>
          {(intents?.rows ?? []).length ? (
            <Card className="num flex flex-col gap-1.5 p-3.5">
              <span className="font-semibold">eConfirm</span>
              {intents!.rows.map((p, i) => (
                <span key={i} className="text-muted">
                  {p.provider_txn_id ?? '—'} · {p.confirmation_code ?? 'no M-Pesa code'} · {p.status}
                </span>
              ))}
            </Card>
          ) : null}
        </Drawer>
      ) : null}
    </>
  );
}
