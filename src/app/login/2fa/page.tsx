import { redirect } from 'next/navigation';

import { btn } from '@/components/ops/ui';
import { getOps, secondFactorState, verifyCode } from '@/lib/ops/auth';
import { audit } from '@/lib/ops/data';

import { LoginFrame } from '@/components/ops/login-frame';

export const dynamic = 'force-dynamic';

/**
 * Step 2 of 2: the authenticator code. Required for every admin: an account
 * without one sets it up here (scan the QR, type a code) before it can see
 * anything.
 */
export default async function SecondFactorPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const params = await searchParams;
  const next = params.next && params.next.startsWith('/') ? params.next : '/';
  if (await getOps()) redirect(next);
  const state = await secondFactorState();
  if (state.kind === 'signed-out') redirect('/login');

  async function verify(formData: FormData) {
    'use server';
    const factorId = String(formData.get('factor') ?? '');
    const code = String(formData.get('code') ?? '').replace(/\D/g, '');
    const enrolling = formData.get('enrolling') === '1';
    const ok = await verifyCode(factorId, code);
    if (!ok) redirect(`/login/2fa?error=${encodeURIComponent('That code is wrong or expired. Try the new one.')}&next=${encodeURIComponent(next)}`);
    const ops = await getOps();
    if (ops) await audit(`${ops.email} (${ops.role})`, enrolling ? 'ops_2fa_enrolled' : 'ops_signed_in', { at: new Date().toISOString() });
    redirect(next);
  }

  return (
    <LoginFrame
      title={state.kind === 'enroll' ? 'Set up your authenticator' : 'Enter your code'}
      line={state.kind === 'enroll' ? 'Every admin needs one. Scan this with Google Authenticator, 1Password or Authy, then type the 6-digit code.' : 'Open your authenticator app and type the 6-digit code for E-Space Ops.'}
    >
      {params.error ? (
        <p role="alert" className="m-0 rounded-[8px] bg-red-soft px-3 py-2 text-red">
          {params.error}
        </p>
      ) : null}
      {state.kind === 'enroll' ? (
        <div className="flex flex-col items-center gap-3">
          {/* Supabase returns the QR as an SVG data URL. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={state.qr} alt="QR code for your authenticator app" width={180} height={180} className="rounded-[8px] bg-white p-2" />
          <p className="m-0 text-center text-[12px] text-muted">
            Can’t scan? Enter this key: <span className="num font-semibold tracking-wider text-text">{state.secret}</span>
          </p>
        </div>
      ) : null}
      <form action={verify} className="flex flex-col gap-3">
        <input type="hidden" name="factor" value={state.factorId} />
        <input type="hidden" name="enrolling" value={state.kind === 'enroll' ? '1' : '0'} />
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
        <button type="submit" className={btn.primary + ' py-3 text-[14px]'}>
          {state.kind === 'enroll' ? 'Turn on 2FA and continue' : 'Verify'}
        </button>
      </form>
      <form action="/api/logout" method="post">
        <button type="submit" className="cursor-pointer border-0 bg-transparent p-0 text-faint hover:text-text">
          Use a different account
        </button>
      </form>
    </LoginFrame>
  );
}
