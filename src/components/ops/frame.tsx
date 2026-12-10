import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';

import { getOps, serviceKeyMissing, twoFactorRequired } from '@/lib/ops/auth';
import { opsCounts } from '@/lib/ops/data';
import { initials } from '@/lib/ops/format';
import { healthSummary } from '@/lib/ops/health-summary';
import { environmentName } from '@/lib/supabase';

import { CommandPalette } from './command-palette';
import { LiveProvider } from './live';
import { Sidebar } from './sidebar';

const ROLE: Record<string, string> = { owner: 'Owner', finance: 'Finance', verifier: 'Verifier', support: 'Support' };

/** The console frame: sidebar (live counts), ⌘K palette, then the page. */
export async function OpsFrame({ children, refreshOn }: { children: ReactNode; refreshOn?: string[] }) {
  const ops = await getOps();
  if (!ops) redirect('/login');
  const [counts, health, twoFactor] = await Promise.all([opsCounts(), healthSummary().catch(() => null), twoFactorRequired()]);
  return (
    <LiveProvider initial={counts.data} url={process.env.SUPABASE_URL ?? ''} anonKey={process.env.SUPABASE_ANON_KEY ?? ''} refreshOn={refreshOn}>
      <div className="flex min-h-screen flex-col bg-black text-text md:flex-row">
        <Sidebar
          role={ops.role}
          roleLabel={ROLE[ops.role] ?? ops.role}
          name={ops.name}
          initials={initials(ops.name)}
          env={environmentName()}
          healthTone={health?.tone ?? 'amber'}
          twoFactor={twoFactor}
        />
        <main className="flex min-w-0 flex-1 flex-col border-border md:border-l">
          {serviceKeyMissing() ? (
            <div role="alert" className="border-b border-red-line bg-red-soft px-4 py-2.5 text-red md:px-7">
              This deployment has no <b>SUPABASE_SERVICE_ROLE_KEY</b>, so pages can’t load their data. Add it in Vercel → espace-admin → Settings → Environment Variables (server-only, not NEXT_PUBLIC_), for Production and Preview, then redeploy.
            </div>
          ) : null}
          {children}
        </main>
      </div>
      <CommandPalette />
    </LiveProvider>
  );
}

/** Breadcrumb header: "Money / Finance", then actions on the right. */
export function PageHeader({ crumb, title, children }: { crumb?: string; title: string; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 md:px-7">
      <div className="flex gap-2">
        {crumb ? <span className="text-faint">{crumb} /</span> : null}
        <span className="font-semibold">{title}</span>
      </div>
      {children ? <div className="flex flex-wrap items-center gap-2.5">{children}</div> : null}
    </header>
  );
}
