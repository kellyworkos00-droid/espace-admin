'use client';

import { useActionState, useEffect, useRef, useState, useTransition } from 'react';

import { btn } from './ui';

type Started = { factorId: string; qr: string; secret: string } | { error: string };

/**
 * The code form. A wrong code returns an error WITHOUT reloading the page, so
 * the QR and key on screen stay the same. Set-up keys are created once.
 */
export function TwoFactorForm({
  mode,
  factorId,
  hint,
  start,
  verify,
}: {
  mode: 'verify' | 'pending' | 'fresh';
  factorId: string | null;
  hint: string | null;
  start: () => Promise<Started>;
  verify: (prev: { error: string | null }, formData: FormData) => Promise<{ error: string | null }>;
}) {
  const [state, action, verifying] = useActionState(verify, { error: null });
  const [setup, setSetup] = useState<Started | null>(null);
  const [starting, startTransition] = useTransition();
  const asked = useRef(false);

  const begin = () =>
    startTransition(async () => {
      setSetup(await start());
    });

  // A brand-new set-up shows its key straight away (once).
  useEffect(() => {
    if (mode === 'fresh' && !asked.current) {
      asked.current = true;
      begin();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const shown = setup && 'factorId' in setup ? setup : null;
  const currentFactor = shown?.factorId ?? factorId;
  const enrolling = mode !== 'verify';

  return (
    <div className="flex flex-col gap-4">
      {setup && 'error' in setup ? (
        <p role="alert" className="m-0 rounded-[8px] bg-red-soft px-3 py-2 text-red">
          {setup.error}
        </p>
      ) : null}

      {shown ? (
        <div className="flex flex-col items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={shown.qr} alt="QR code for your authenticator app" width={180} height={180} className="rounded-[8px] bg-white" />
          <p className="m-0 text-center text-[12px] text-muted">
            Can’t scan? In Google Authenticator tap + → Enter a setup key, name it “E-Space Ops”, and paste:
          </p>
          <span className="num rounded-[8px] bg-raised px-3 py-2 text-center font-semibold tracking-wider break-all text-text select-all">{shown.secret}</span>
        </div>
      ) : null}

      {mode === 'fresh' && !shown && starting ? <p className="m-0 text-muted">Preparing your key…</p> : null}

      {mode === 'pending' && !shown ? (
        <div className="flex flex-col gap-2 rounded-[8px] border border-border bg-black p-3">
          <span>
            Use the <b>E-Space Ops</b> entry you already added to your app{hint ? (
              <>
                {' '}
                (its key ends in <b className="num">{hint}</b>)
              </>
            ) : null}
            .
          </span>
          <button type="button" onClick={begin} disabled={starting} className="cursor-pointer self-start border-0 bg-transparent p-0 text-green-light hover:underline">
            {starting ? 'Making a new key…' : 'I didn’t add it: show a new QR and key'}
          </button>
        </div>
      ) : null}

      {currentFactor ? (
        <form action={action} className="flex flex-col gap-3">
          <input type="hidden" name="factor" value={currentFactor} />
          <input type="hidden" name="enrolling" value={enrolling ? '1' : '0'} />
          {state.error ? (
            <p role="alert" className="m-0 rounded-[8px] bg-red-soft px-3 py-2 text-red">
              {state.error}
            </p>
          ) : null}
          <label className="flex flex-col gap-1.5">
            <span className="font-semibold">Authenticator code</span>
            <input
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              autoFocus
              placeholder="000000"
              className={btn.input + ' num py-3 text-[24px] tracking-[0.4em]'}
            />
          </label>
          <button type="submit" disabled={verifying} className={btn.primary + ' py-3 text-[14px]'}>
            {verifying ? 'Checking…' : enrolling ? 'Turn on 2FA and continue' : 'Verify'}
          </button>
        </form>
      ) : null}
    </div>
  );
}
