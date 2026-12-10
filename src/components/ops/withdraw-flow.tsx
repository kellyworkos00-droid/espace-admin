'use client';

import { Landmark } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import type { WithdrawAvailable } from '@/lib/ops/data';
import { clock, kes } from '@/lib/ops/format';
import type { OpsWithdrawal, PayoutAccount, PayoutMode } from '@/lib/ops/payouts';

import { Stepper } from './ui';

const STEPS = ['Amount', 'Confirm', 'Done'];
const fmt = (n: number) => n.toLocaleString('en-KE');

function newKey() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

/** Amount → Confirm → Done, exactly as the Withdraw artboard. Rules are enforced on the server. */
export function WithdrawFlow({
  mode,
  balance,
  accounts,
  fees,
  needsCode = true,
}: {
  mode: PayoutMode;
  needsCode?: boolean;
  balance: WithdrawAvailable;
  accounts: PayoutAccount[];
  fees: { mpesa: { kes: number; quoted: boolean }; bank: { kes: number; quoted: boolean } };
}) {
  const avail = balance.available_kes;
  const [step, setStep] = useState(1);
  const [amount, setAmount] = useState(avail >= 100 ? String(Math.min(avail, 30000)) : '');
  const firstUsable = accounts.find((a) => !a.usableAt && a.verified) ?? accounts[0];
  const [dest, setDest] = useState(firstUsable?.id ?? '');
  const [code, setCode] = useState('');
  const codeOk = !needsCode || code.length === 6;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [w, setW] = useState<OpsWithdrawal | null>(null);
  const [repeatSeen, setRepeatSeen] = useState(false);
  const [reference, setReference] = useState('');
  const keyRef = useRef<string>('');

  const amt = Math.floor(Number(amount) || 0);
  const account = accounts.find((a) => a.id === dest);
  const fee = account ? fees[account.kind] : { kes: 0, quoted: false };
  const tooMuch = amt > avail;
  const valid = amt >= 100 && amt <= avail && Boolean(account) && !account?.usableAt && Boolean(account?.verified);

  // Done: follow the status (webhooks in mock mode; your own steps in manual mode).
  useEffect(() => {
    if (step !== 3 || !w || w.status === 'paid' || w.status === 'failed') return;
    const t = setInterval(async () => {
      const r = await fetch(`/api/ops/withdraw?id=${w.id}`, { cache: 'no-store' }).catch(() => null);
      if (r?.ok) setW(((await r.json()) as { withdrawal: OpsWithdrawal }).withdrawal);
    }, 2000);
    return () => clearInterval(t);
  }, [step, w]);

  const confirm = async () => {
    if (busy) return; // the server is idempotent too: same key, one withdrawal
    setBusy(true);
    setError(null);
    const res = await fetch('/api/ops/withdraw', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op: 'request', key: keyRef.current, amount: amt, account: dest, code }),
    }).catch(() => null);
    const j = res ? await res.json().catch(() => ({})) : { error: 'No connection. Nothing was sent.' };
    setBusy(false);
    if (!res || !res.ok) {
      setError(j.error ?? 'Refused. Nothing was sent.');
      if (res?.status === 401) setCode('');
      return;
    }
    if (j.repeat) setRepeatSeen(true);
    setW(j.withdrawal);
    setStep(3);
  };

  const manualStep = async (op: 'reference' | 'paid') => {
    if (!w) return;
    setBusy(true);
    const res = await fetch('/api/ops/withdraw', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op, id: w.id, reference }) }).catch(() => null);
    const j = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res?.ok) return setError(j.error ?? 'Refused.');
    setW(j.withdrawal);
  };

  const card = (sel: boolean) =>
    `flex w-full cursor-pointer items-center gap-3 rounded-[12px] p-3 text-left text-text ${sel ? 'border border-green bg-green-soft' : 'border border-border bg-black'} disabled:cursor-not-allowed disabled:opacity-60`;
  const evAt = (s: string) => w?.events.find((e) => e.status === s)?.at;

  return (
    <section aria-label="Withdrawal" className="flex max-w-[620px] flex-[2_1_420px] flex-col gap-5 rounded-[16px] border border-border bg-card p-6">
      <Stepper steps={STEPS} current={step} />

      {step === 1 ? (
        <div className="flex flex-col gap-[18px]">
          <div>
            <h1 className="m-0 text-[22px] font-semibold tracking-[-0.01em]">Withdraw E-Space revenue</h1>
            <p className="mt-1.5 mb-0 text-muted">Money goes only to the owner’s verified accounts. Every withdrawal is written to the audit log.</p>
          </div>
          <div className="num flex flex-col gap-2 rounded-[12px] border border-border bg-black p-3.5">
            <div className="flex justify-between">
              <span className="text-muted">Platform balance</span>
              <span>{kes(balance.platform_kes)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">Reserved for possible refunds</span>
              <span className="text-amber">− {kes(balance.reserved_kes)}</span>
            </div>
            <div className="flex justify-between border-t border-border pt-2 font-semibold">
              <span>Available to withdraw</span>
              <span className="text-green-light">{kes(avail)}</span>
            </div>
          </div>
          <label className="flex flex-col gap-2">
            <span className="font-semibold">Amount (KES)</span>
            <input
              type="number"
              inputMode="numeric"
              min={100}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              aria-invalid={tooMuch || (amt > 0 && amt < 100)}
              className="num rounded-[10px] border border-line bg-black px-3.5 py-3 text-[24px] font-semibold text-text focus:outline-2 focus:outline-green"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            {[
              ['25%', Math.floor(avail * 0.25)],
              ['50%', Math.floor(avail * 0.5)],
              ['Max', avail],
            ].map(([l, v]) => (
              <button key={l} type="button" onClick={() => setAmount(String(v))} className="cursor-pointer rounded-[8px] border border-line bg-[#111] px-3 py-1.5 text-text hover:bg-border">
                {l}
              </button>
            ))}
          </div>
          {tooMuch ? <p className="-mt-2 mb-0 text-red">That’s more than the {kes(avail)} available.</p> : null}
          {amt > 0 && amt < 100 ? <p className="-mt-2 mb-0 text-red">The minimum is KES 100.</p> : null}
          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className="mb-2 font-semibold">Send to</legend>
            {accounts.length === 0 ? (
              <p className="m-0 text-muted">
                No payout account yet. <Link href="/settings?tab=payouts" className="text-green-light">Add one in Settings</Link> (it can be used 24 hours after it’s added).
              </p>
            ) : null}
            {accounts.map((a) => (
              <button key={a.id} type="button" disabled={Boolean(a.usableAt) || !a.verified} aria-pressed={dest === a.id} onClick={() => setDest(a.id)} className={card(dest === a.id)}>
                <span className="flex h-9 w-9 items-center justify-center rounded-[8px] bg-raised text-[11px] font-bold text-green-light">{a.kind === 'mpesa' ? 'M' : <Landmark size={16} strokeWidth={1.75} />}</span>
                <span className="flex flex-1 flex-col text-left">
                  <span className="font-semibold">
                    {a.label} · {a.masked}
                  </span>
                  <span className="text-muted">{a.usableAt ? `New account: usable from ${clock(a.usableAt)} (24 h wait)` : !a.verified ? 'Not confirmed yet' : a.arrives}</span>
                </span>
                <span className="text-green">{dest === a.id ? '✓' : ''}</span>
              </button>
            ))}
          </fieldset>
          <button
            type="button"
            disabled={!valid}
            onClick={() => {
              keyRef.current = newKey();
              setCode('');
              setError(null);
              setStep(2);
            }}
            className="cursor-pointer rounded-[10px] border-0 bg-green p-[13px] text-[14px] font-semibold text-black disabled:cursor-not-allowed disabled:bg-border disabled:text-faint"
          >
            {valid ? 'Continue' : `Enter an amount from KES 100 to ${fmt(avail)}`}
          </button>
        </div>
      ) : null}

      {step === 2 && account ? (
        <div className="flex flex-col gap-[18px]">
          <div>
            <h1 className="m-0 text-[22px] font-semibold">Confirm withdrawal</h1>
            <p className="mt-1.5 mb-0 text-muted">{needsCode ? 'Check the details, then enter the 6-digit code from your authenticator app.' : 'Check the details, then confirm.'}</p>
          </div>
          <div className="num flex flex-col gap-2.5 rounded-[12px] border border-border bg-black p-3.5">
            <div className="flex justify-between">
              <span className="text-muted">Amount</span>
              <span>KES {fmt(amt)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">eConfirm payout fee {fee.quoted ? '(quote)' : ''}</span>
              <span>{fee.quoted ? `− KES ${fmt(fee.kes)}` : 'Charged by eConfirm when you send'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">To</span>
              <span>
                {account.label} {account.masked}
              </span>
            </div>
            <div className="flex justify-between border-t border-border pt-2.5 font-semibold">
              <span>You receive</span>
              <span className="text-green-light">KES {fmt(Math.max(amt - fee.kes, 0))}</span>
            </div>
          </div>
          {needsCode ? (
          <label className="flex flex-col gap-2">
            <span className="font-semibold">Authenticator code</span>
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="000000"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              className="num w-[220px] rounded-[10px] border border-line bg-black px-3.5 py-3 text-[24px] tracking-[0.4em] text-text"
            />
          </label>
          ) : null}
          {error ? (
            <p role="alert" className="m-0 rounded-[8px] bg-red-soft px-3 py-2 text-red">
              {error}
            </p>
          ) : null}
          <div className="flex gap-2.5">
            <button type="button" onClick={() => setStep(1)} className="cursor-pointer rounded-[10px] border border-line bg-black px-[18px] py-3 text-text">
              Back
            </button>
            <button
              type="button"
              disabled={!codeOk || busy}
              onClick={confirm}
              className="flex-1 cursor-pointer rounded-[10px] border-0 bg-green p-3 text-[14px] font-semibold text-black disabled:cursor-not-allowed disabled:bg-border disabled:text-faint"
            >
              {codeOk ? (busy ? 'Sending…' : `Withdraw KES ${fmt(amt)}`) : 'Enter the 6-digit code'}
            </button>
          </div>
        </div>
      ) : null}

      {step === 3 && w ? (
        <div className="flex flex-col items-start gap-[18px]">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-green-soft">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#6FE0B8" strokeWidth="2.2" aria-hidden="true">
              <path d="M5 12l5 5 9-10" />
            </svg>
          </div>
          <div>
            <h1 className="m-0 text-[22px] font-semibold">KES {fmt(Math.max(w.amount_kes - w.fee_kes, 0))} is on its way</h1>
            <p className="mt-1.5 mb-0 text-muted">
              To {w.destination_masked} · reference {w.provider_ref ?? w.reference ?? w.request_key.slice(0, 8).toUpperCase()}
              {repeatSeen ? ' · this request was already sent once, so nothing was sent twice' : ''}
            </p>
          </div>
          <ol className="num m-0 flex w-full list-none flex-col gap-2.5 p-0" aria-label="Status">
            <li className="flex items-center gap-2.5">
              <span className="text-green">●</span>
              <span>Requested · {clock(evAt('requested'))}</span>
            </li>
            <li className="flex items-center gap-2.5">
              <span className={w.sent_at ? 'text-green' : 'text-amber'}>{w.sent_at ? '●' : '◐'}</span>
              <span className={w.sent_at ? '' : 'text-muted'}>{w.sent_at ? `Sent to eConfirm · ${clock(w.sent_at)}` : mode === 'manual' ? 'Send it from the eConfirm dashboard, then enter the reference' : 'Sending to eConfirm…'}</span>
            </li>
            <li className="flex items-center gap-2.5">
              <span className={w.status === 'paid' ? 'text-green' : w.status === 'failed' ? 'text-red' : 'text-amber'}>{w.status === 'paid' ? '●' : w.status === 'failed' ? '●' : '◐'}</span>
              <span className={w.status === 'paid' ? '' : 'text-muted'}>
                {w.status === 'paid' ? `Paid · ${clock(w.paid_at)}` : w.status === 'failed' ? `Failed · ${w.failure_reason ?? ''}` : 'Paid · waiting for confirmation'}
              </span>
            </li>
          </ol>
          {mode === 'manual' && w.status === 'requested' ? (
            <div className="flex w-full flex-wrap gap-2">
              <input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="eConfirm / bank reference" className="flex-1 rounded-[8px] border border-border bg-black px-2.5 py-2 text-text" />
              <button type="button" disabled={busy || reference.trim().length < 4} onClick={() => manualStep('reference')} className="cursor-pointer rounded-[8px] border-0 bg-green px-3.5 py-2 font-semibold text-black disabled:bg-border disabled:text-faint">
                Sent: record it
              </button>
            </div>
          ) : null}
          {mode === 'manual' && w.status === 'sent' ? (
            <button type="button" disabled={busy} onClick={() => manualStep('paid')} className="cursor-pointer rounded-[8px] border border-line bg-black px-3.5 py-2 text-text">
              It arrived: mark paid
            </button>
          ) : null}
          {error ? <p className="m-0 text-red">{error}</p> : null}
          <div className="flex gap-2.5">
            <Link href="/finance" className="rounded-[10px] border border-line px-4 py-[11px] text-text no-underline">
              Back to Finance
            </Link>
            <a href={`/withdraw/receipt/${w.id}`} target="_blank" rel="noreferrer" className="rounded-[10px] border-0 bg-text px-4 py-[11px] font-semibold text-black no-underline">
              Download receipt
            </a>
          </div>
        </div>
      ) : null}
    </section>
  );
}
