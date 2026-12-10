import { redirect } from 'next/navigation';

import { btn } from '@/components/ops/ui';
import { LoginFrame } from '@/components/ops/login-frame';
import { getOps, signIn } from '@/lib/ops/auth';

export const dynamic = 'force-dynamic';

const REASONS: Record<string, string> = {
  idle: 'You were signed out after 12 hours without activity.',
  expired: 'Your session expired. Sign in again.',
};

/** Step 1 of 2: email and password (Supabase Auth). Step 2 is the authenticator code. */
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; reason?: string; next?: string }> }) {
  const params = await searchParams;
  if (await getOps()) redirect(params.next && params.next.startsWith('/') ? params.next : '/');

  async function submit(formData: FormData) {
    'use server';
    const email = String(formData.get('email') ?? '');
    const password = String(formData.get('password') ?? '');
    const next = String(formData.get('next') ?? '/');
    const result = await signIn(email, password);
    if (!result.ok) redirect(`/login?error=${encodeURIComponent(result.error)}`);
    const safe = next.startsWith('/') ? next : '/';
    redirect(result.next === 'done' ? safe : `/login/2fa?next=${encodeURIComponent(safe)}`);
  }

  return (
    <LoginFrame title="Sign in to E-Space Ops" line="Sign in with your console email and password.">
      {params.reason && REASONS[params.reason] ? <p className="m-0 rounded-[8px] bg-amber-soft px-3 py-2 text-amber">{REASONS[params.reason]}</p> : null}
      {params.error ? (
        <p role="alert" className="m-0 rounded-[8px] bg-red-soft px-3 py-2 text-red">
          {params.error}
        </p>
      ) : null}
      <form action={submit} className="flex flex-col gap-3">
        <input type="hidden" name="next" value={params.next ?? '/'} />
        <label className="flex flex-col gap-1.5">
          <span className="font-semibold">Email</span>
          <input name="email" type="email" autoComplete="username" required className={btn.input + ' py-2.5 text-[14px]'} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="font-semibold">Password</span>
          <input name="password" type="password" autoComplete="current-password" required className={btn.input + ' py-2.5 text-[14px]'} />
        </label>
        <button type="submit" className={btn.primary + ' mt-1 py-3 text-[14px]'}>
          Continue
        </button>
      </form>
    </LoginFrame>
  );
}
