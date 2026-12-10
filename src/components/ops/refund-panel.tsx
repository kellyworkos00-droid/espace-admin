import type { ReactNode } from 'react';

import { clock, kes, until } from '@/lib/ops/format';
import type { RefundChecks } from '@/lib/ops/refund';

export { allPass, type RefundChecks } from '@/lib/ops/refund';

import { Card, MoneyRow, Pill, SafetyCheck } from './ui';

export type RefundView = {
  title: string;
  subtitle: string;
  endsAt: string | null;
  status: string | null;
  reason: string | null;
  report: string | null;
  evidence: string[];
  choice: string | null;
  spacerReply: string | null;
  spacerName: string | null;
  disputed: boolean;
  history: string;
  photoGps: string;
  checks: RefundChecks;
  escrowKes: number;
  lines: { label: string; kes: number }[];
  totalKes: number;
  destination: string | null;
  providerFeeKept: number;
};

/** Issues & refunds detail (Refunds artboard). `actions` is the action bar (a form). */
export function RefundPanel({ v, actions }: { v: RefundView; actions: ReactNode }) {
  return (
    <section aria-label="Refund review" className="flex min-w-0 flex-[999_1_560px] flex-col gap-3.5 px-4 py-5 md:px-6">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-col gap-0.5">
          <span className="text-[17px] font-semibold">{v.title}</span>
          <span className="num text-muted">{v.subtitle}</span>
        </div>
        {v.endsAt ? (
          <div className="num flex flex-col items-end gap-0.5">
            <span className={`text-[16px] font-semibold ${v.status === 'on_hold' ? 'text-red' : 'text-amber'}`}>{v.status === 'on_hold' ? 'On hold' : `Sends in ${until(v.endsAt)}`}</span>
            <span className="text-[12px] text-muted">Refund window ends {clock(v.endsAt)}</span>
          </div>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Card className="flex flex-col gap-2.5 p-3.5">
          <div className="flex items-center justify-between">
            <h2 className="m-0 text-[13px] font-semibold">What the tenant reported</h2>
            {v.reason ? <Pill tone="red">{v.reason}</Pill> : null}
          </div>
          <p className="m-0 leading-normal">{v.report ? `“${v.report}”` : 'No written report.'}</p>
          {v.evidence.length ? (
            <div className="grid grid-cols-3 gap-2">
              {v.evidence.slice(0, 6).map((src) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={src} src={src} alt="Tenant evidence" className="aspect-[1.2] w-full rounded-[8px] bg-[#161616] object-cover" />
              ))}
            </div>
          ) : null}
          <span className="text-[12px] text-muted">
            Tenant chose: <b className="text-text">{v.choice ?? '—'}</b> (offered “find another place” first)
          </span>
        </Card>
        <Card className="flex flex-col gap-2.5 p-3.5">
          <h2 className="m-0 text-[13px] font-semibold">Spacer’s reply</h2>
          <p className="m-0 leading-normal text-muted">
            {v.spacerReply
              ? `“${v.spacerReply}”`
              : `No reply yet. ${v.spacerName ?? 'The Spacer'} was notified. If they dispute, the refund pauses automatically for your decision.`}
          </p>
          {v.disputed ? <Pill tone="red">Disputed · refund paused</Pill> : null}
          <div className="flex flex-col gap-1.5 border-t border-border pt-2.5">
            <span className="font-semibold">Listing history</span>
            <span className="num text-muted">{v.history}</span>
            <span className="text-muted">{v.photoGps}</span>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <Card className="flex flex-col gap-2 p-3.5">
          <h2 className="m-0 text-[13px] font-semibold">Safety checks before sending</h2>
          <SafetyCheck label="Money still in escrow" ok={v.checks.escrow_held} value={kes(v.escrowKes)} />
          <SafetyCheck label="eConfirm says payment settled" ok={v.checks.settled} />
          <SafetyCheck label="No other refund for this booking" ok={v.checks.single_live_refund} />
          <SafetyCheck label="Amount not more than paid" ok={v.checks.amount_ok} />
          <SafetyCheck label="Tenant refund history (30 days)" ok={v.checks.abuse_ok} value={String(v.checks.history_30d)} warn />
        </Card>
        <Card className="num flex flex-col gap-2 p-3.5">
          <h2 className="m-0 text-[13px] font-semibold">Refund</h2>
          {v.lines.map((l) => (
            <MoneyRow key={l.label} label={l.label} value={l.kes.toLocaleString('en-KE')} />
          ))}
          <MoneyRow border strong label={v.destination ? `To M-Pesa ${v.destination}` : 'To the payer'} value={kes(v.totalKes)} />
          {v.providerFeeKept > 0 ? <span className="text-[12px] text-amber">The tenant bears the eConfirm fee ({kes(v.providerFeeKept)}): it is never refunded.</span> : null}
        </Card>
      </div>

      {actions}
    </section>
  );
}
