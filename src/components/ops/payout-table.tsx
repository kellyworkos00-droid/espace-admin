'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';

import type { PayoutRow } from '@/lib/ops/data';
import { age, kes, roleLabel } from '@/lib/ops/format';
import type { PayoutMode } from '@/lib/ops/payouts';

import { Empty, ErrorNote, Pill } from './ui';

const STATUS: Record<string, ['green' | 'amber' | 'red' | 'grey', string]> = {
  pending: ['grey', 'Pending'],
  processing: ['amber', 'Processing'],
  succeeded: ['green', 'Paid'],
  paid: ['green', 'Paid'],
  failed: ['red', 'Failed · Retry'],
  rejected: ['red', 'Rejected'],
  cancelled: ['grey', 'Cancelled'],
};

/** Checkbox table + sticky selection bar (Payouts artboard). */
export function PayoutTable({ rows, tab, mode, error }: { rows: PayoutRow[]; tab: string; mode: PayoutMode; error: string | null }) {
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [note, setNote] = useState<string | null>(null);
  const selectable = (r: PayoutRow) => r.source === 'payout_request' && r.status === 'pending' && r.spacer.id_status === 'verified';
  const chosen = useMemo(() => rows.filter((r) => sel.has(r.key) && selectable(r)), [rows, sel]);
  const total = chosen.reduce((s, r) => s + r.amount_kes, 0);
  const grid = 'grid grid-cols-[36px_1.4fr_110px_1fr_1.3fr_70px_120px] items-center gap-2.5';

  return (
    <section aria-label="Payout requests" className="flex min-w-0 flex-col gap-3.5 px-4 py-5 md:px-6">
      {error ? <ErrorNote what="payouts" error={error} /> : null}
      <div className="overflow-hidden rounded-[12px] border border-border bg-card">
        <div className="overflow-x-auto">
          <div className="num min-w-[820px]">
            <div className={`${grid} border-b border-raised px-3.5 py-2.5 text-[12px] text-faint`}>
              <span />
              <span>Spacer</span>
              <span className="text-right">Amount</span>
              <span>Send to</span>
              <span>Checks</span>
              <span>Waiting</span>
              <span>Status</span>
            </div>
            {rows.length === 0 ? <Empty title={tab === 'action' ? 'Nothing needs you.' : 'Nothing here.'} line={tab === 'action' ? 'Spacer withdrawals go out through eConfirm automatically.' : undefined} /> : null}
            {rows.map((r) => {
              const can = selectable(r);
              const [tone, label] = STATUS[r.status] ?? ['grey', r.status];
              return (
                <div key={r.key} className={`${grid} ops-row border-b border-raised px-3.5 py-3 ${sel.has(r.key) ? 'bg-green-soft' : ''}`}>
                  <span>
                    {can ? (
                      <input
                        type="checkbox"
                        aria-label={`Select ${r.spacer.name ?? 'payout'}`}
                        checked={sel.has(r.key)}
                        onChange={(e) =>
                          setSel((s) => {
                            const n = new Set(s);
                            if (e.target.checked) n.add(r.key);
                            else n.delete(r.key);
                            return n;
                          })
                        }
                        className="h-4 w-4 accent-[#2BB38A]"
                      />
                    ) : null}
                  </span>
                  <Link href={`/payouts?tab=${tab}&open=${encodeURIComponent(r.key)}`} scroll={false} className="flex flex-col text-text no-underline">
                    <span className="font-semibold">{r.spacer.name ?? 'Spacer'}</span>
                    <span className="text-[12px] text-faint">
                      {roleLabel(r.spacer.kind)}
                      {r.source === 'payout_request' ? ' · legacy request' : ''}
                    </span>
                  </Link>
                  <span className="text-right font-semibold">{kes(r.amount_kes)}</span>
                  <span className="text-muted">{r.send_to ?? '—'}</span>
                  <span className="flex flex-wrap gap-1.5">
                    {r.spacer.id_status === 'verified' ? <Pill tone="green">ID ✓</Pill> : <Pill tone="red">ID not verified</Pill>}
                    {r.first_payout ? <Pill tone="amber">First payout</Pill> : null}
                    {r.number_age_days !== null && r.number_age_days < 1 ? <Pill tone="amber">New number</Pill> : null}
                    {r.failure_reason ? <Pill tone="red">{r.failure_reason.slice(0, 28)}</Pill> : null}
                  </span>
                  <span className="text-muted">{age(r.created_at)}</span>
                  <span>
                    <Pill tone={tone}>{r.spacer.id_status !== 'verified' && r.status === 'pending' ? 'Blocked' : label}</Pill>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <div className="num sticky bottom-3 flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-border bg-card px-3.5 py-3">
        <span>
          <b>{chosen.length} selected</b> <span className="text-muted">· {kes(total)} · eConfirm fees quoted before sending</span>
        </span>
        <div className="flex gap-2">
          <button type="button" disabled={!chosen.length} onClick={() => setNote(`${chosen.length} held. Open each to record why.`)} className="cursor-pointer rounded-[8px] border border-line bg-black px-3.5 py-[9px] text-text disabled:cursor-not-allowed disabled:text-faint">
            Hold
          </button>
          <button
            type="button"
            disabled={!chosen.length}
            onClick={() =>
              setNote(
                mode === 'mock'
                  ? `Mock mode: ${chosen.length} payouts of ${kes(total)} would be sent. No money moved.`
                  : 'eConfirm has no batch payout API: Spacers are paid per escrow when they withdraw in the app. Open a legacy request to record a manual M-Pesa payout instead.',
              )
            }
            className="cursor-pointer rounded-[8px] border-0 bg-green px-4 py-[9px] font-semibold text-black disabled:cursor-not-allowed disabled:bg-border disabled:text-faint"
          >
            Send {kes(total)} via eConfirm
          </button>
        </div>
      </div>
      {note ? (
        <p role="status" className="m-0 rounded-[8px] bg-amber-soft px-3 py-2 text-amber">
          {note}
        </p>
      ) : null}
      <p className="m-0 text-[12px] text-faint">Unverified Spacers can’t be paid until their ID is approved. Manual M-Pesa recording is only a fallback and needs a reason.</p>
    </section>
  );
}
