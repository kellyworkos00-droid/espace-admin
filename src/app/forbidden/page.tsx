import Link from 'next/link';

import { btn } from '@/components/ops/ui';

export default async function Forbidden({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const { from } = await searchParams;
  return (
    <main className="flex min-h-screen items-center justify-center bg-black px-4 text-text">
      <div className="flex max-w-[420px] flex-col gap-3 rounded-[16px] border border-border bg-card p-6">
        <h1 className="m-0 text-[20px] font-semibold">Your role can’t open this</h1>
        <p className="m-0 text-muted">{from ? `${from} needs a different role.` : 'This page needs a different role.'} The owner can change roles in Settings → Team.</p>
        <Link href="/" className={btn.secondary + ' self-start'}>
          Back to the Command centre
        </Link>
      </div>
    </main>
  );
}
