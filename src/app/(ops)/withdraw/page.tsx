import { PageHeader } from '@/components/ops/frame';
import { WithdrawFlow } from '@/components/ops/withdraw-flow';
import { Card, Pill } from '@/components/ops/ui';
import { requireOps, twoFactorRequired } from '@/lib/ops/auth';
import { clock, kes } from '@/lib/ops/format';
import { payoutAccounts, payoutMode, quoteFee, recentWithdrawals, withdrawBalance } from '@/lib/ops/payouts';

export const dynamic = 'force-dynamic';

/** Withdraw revenue (redesign §3.6). Owner only. */
export default async function WithdrawPage() {
  await requireOps('/withdraw', ['owner']);
  const mode = payoutMode();
  const [balance, accounts, recent] = await Promise.all([withdrawBalance(mode), payoutAccounts(mode), recentWithdrawals(mode)]);
  const needsCode = await twoFactorRequired();
  const fees = { mpesa: quoteFee(mode, 'mpesa'), bank: quoteFee(mode, 'bank') };

  return (
    <>
      <PageHeader crumb="Money / Finance" title="Withdraw revenue">
        {mode === 'mock' ? <Pill tone="amber">Mock payouts · no money moves on this deployment</Pill> : <Pill tone="green">Live · manual send through eConfirm</Pill>}
      </PageHeader>
      <div className="flex w-full max-w-[1200px] flex-wrap gap-5 px-4 py-7 md:px-7">
        <WithdrawFlow mode={mode} balance={balance} accounts={accounts} fees={fees} needsCode={needsCode} />
        <aside className="flex flex-[1_1_300px] flex-col gap-4">
          <Card className="flex flex-col gap-2.5 rounded-[16px] p-[18px]">
            <h2 className="m-0 text-[14px] font-semibold">Recent withdrawals</h2>
            {recent.length === 0 ? <span className="text-muted">None yet.</span> : null}
            {recent.map((w, i) => (
              <div key={w.id} className={`num flex justify-between py-2 ${i < recent.length - 1 ? 'border-b border-raised' : ''}`}>
                <span className="flex flex-col">
                  <span>{kes(w.amount_kes)}</span>
                  <span className="text-[12px] text-faint">
                    {w.method === 'mpesa' ? 'M-Pesa' : 'Bank'} · {clock(w.requested_at)}
                  </span>
                </span>
                <Pill tone={w.status === 'paid' ? 'green' : w.status === 'failed' ? 'red' : 'amber'} className="self-center">
                  {w.status === 'paid' ? 'Paid' : w.status === 'failed' ? 'Failed' : w.status === 'sent' ? 'Sent' : 'Requested'}
                </Pill>
              </div>
            ))}
          </Card>
          <Card className="flex flex-col gap-2.5 rounded-[16px] p-[18px]">
            <h2 className="m-0 text-[14px] font-semibold">How it stays safe</h2>
            <p className="m-0 leading-normal text-muted">
              Only the owner role can withdraw. {needsCode ? 'A fresh 2-step code is needed every time.' : '2-step codes are switched off for now.'} Money held for possible refunds can’t be withdrawn. A new payout account waits 24 hours before first use. A double click sends once.
            </p>
            {mode === 'manual' ? (
              <p className="m-0 leading-normal text-muted">
                eConfirm has no payout API, so you send the money from the eConfirm dashboard and enter its reference here. That posts the ledger entry. The fee is whatever eConfirm charges when you send.
              </p>
            ) : null}
          </Card>
        </aside>
      </div>
    </>
  );
}
