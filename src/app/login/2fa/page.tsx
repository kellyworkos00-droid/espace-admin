import { redirect } from 'next/navigation';

import { LoginFrame } from '@/components/ops/login-frame';
import { TwoFactorForm } from '@/components/ops/two-factor-form';
import { clearEnrolmentCookie, getOps, secondFactorState, startEnrolment, twoFactorRequired, verifyCode } from '@/lib/ops/auth';
import { audit } from '@/lib/ops/data';

export const dynamic = 'force-dynamic';

/**
 * Step 2 of 2: the authenticator code. Required for every admin: an account
 * without one sets it up here (scan the QR or type the key, then a code).
 * The set-up key is created once and kept; a wrong code never changes it.
 */
export default async function SecondFactorPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const params = await searchParams;
  const next = params.next && params.next.startsWith('/') ? params.next : '/';
  if (await getOps()) redirect(next);
  if (!(await twoFactorRequired())) redirect('/login');
  const state = await secondFactorState();
  if (state.kind === 'signed-out') redirect('/login');

  async function start() {
    'use server';
    return startEnrolment();
  }

  async function verify(_prev: { error: string | null }, formData: FormData): Promise<{ error: string | null }> {
    'use server';
    const factorId = String(formData.get('factor') ?? '');
    const code = String(formData.get('code') ?? '').replace(/\D/g, '');
    const enrolling = formData.get('enrolling') === '1';
    if (code.length !== 6) return { error: 'Type the 6-digit code from your authenticator app.' };
    const ok = await verifyCode(factorId, code);
    if (!ok) return { error: 'That code didn’t match. Wait for the next code in the app and try again. Your key stays the same.' };
    await clearEnrolmentCookie();
    const ops = await getOps();
    if (ops) await audit(`${ops.email} (${ops.role})`, enrolling ? 'ops_2fa_enrolled' : 'ops_signed_in', { at: new Date().toISOString() });
    redirect(next);
  }

  return (
    <LoginFrame
      title={state.kind === 'verify' ? 'Enter your code' : 'Set up your authenticator'}
      line={
        state.kind === 'verify'
          ? 'Open your authenticator app and type the 6-digit code for E-Space Ops.'
          : 'Every admin needs one. Add E-Space Ops to Google Authenticator (scan the QR or type the key), then type the 6-digit code it shows.'
      }
    >
      <TwoFactorForm
        mode={state.kind === 'verify' ? 'verify' : state.kind === 'pending' ? 'pending' : 'fresh'}
        factorId={state.kind === 'verify' || state.kind === 'pending' ? state.factorId : null}
        hint={state.kind === 'pending' ? state.hint : null}
        start={start}
        verify={verify}
      />
      <form action="/api/logout" method="post">
        <button type="submit" className="cursor-pointer border-0 bg-transparent p-0 text-faint hover:text-text">
          Use a different account
        </button>
      </form>
    </LoginFrame>
  );
}
