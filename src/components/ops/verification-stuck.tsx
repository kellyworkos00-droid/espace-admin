import Link from 'next/link';

import { Pill, btn } from '@/components/ops/ui';
import { age } from '@/lib/ops/format';
import { STUCK_KIND, type StuckRow } from '@/lib/ops/verification-status';

/**
 * Verifications > Stuck (31 Dec 2026): what the daily safety check finds --
 * "Waiting" with nothing in the queue, a submission missing photos, or waiting
 * over 48 h. "Ask to resubmit" puts the person back to Not started and tells
 * them (reason required, audit-logged); it never approves anybody.
 */
export function VerificationStuck({
  rows,
  error,
  tabs,
  canDecide,
  askResubmit,
  done,
}: {
  rows: StuckRow[];
  error: string | null;
  tabs: { key: string; label: string; n: number | null }[];
  canDecide: boolean;
  askResubmit: (form: FormData) => Promise<void>;
  done?: string;
}) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-border bg-card px-4 py-3 md:px-6">
        <h1 className="m-0 text-[16px] font-semibold">Verifications</h1>
        <nav aria-label="Status" className="flex flex-wrap gap-1">
          {tabs.map((t) => (
            <Link
              key={t.key}
              href={`/verifications?tab=${t.key}`}
              aria-current={t.key === 'stuck' ? 'page' : undefined}
              className={`rounded-[6px] px-2.5 py-[5px] no-underline ${t.key === 'stuck' ? 'bg-text text-black' : 'text-muted hover:bg-raised hover:text-text'}`}
            >
              {t.label} {t.n == null ? null : <span className="num">{t.n}</span>}
            </Link>
          ))}
        </nav>
      </header>

      <div className="flex w-full max-w-[1100px] flex-col gap-3 px-4 py-5 md:px-7">
        {done ? <p className="m-0 rounded-[8px] bg-green-soft px-3 py-2 text-green-light">{done}</p> : null}
        {error ? (
          <p role="alert" className="m-0 rounded-[8px] bg-red-soft px-3 py-2 text-red">
            The stuck check could not run: {error}
          </p>
        ) : null}
        {!error && rows.length === 0 ? <p className="m-0 text-muted">Nothing stuck. Every “Waiting” person has a submission in the queue with all their photos.</p> : null}

        {rows.map((r) => (
          <div key={`${r.kind}:${r.user_id}:${r.verification_id ?? ''}`} className="flex flex-col gap-2 rounded-[10px] border border-border bg-card p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{r.name ?? 'Unnamed account'}</span>
              <Pill tone={r.kind === 'overdue' ? 'amber' : 'red'}>{STUCK_KIND[r.kind]}</Pill>
              <span className="text-muted">{r.detail}</span>
              {r.since ? <span className="num text-muted">· {age(r.since)}</span> : null}
              <span className="flex-1" />
              <Link href={r.verification_id && r.kind !== 'no_queue_item' ? `/verifications?id=${r.verification_id}` : `/people?open=${r.user_id}`} className={btn.secondary}>
                Open
              </Link>
            </div>
            {canDecide && r.kind !== 'overdue' ? (
              <form action={askResubmit} className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="user" value={r.user_id} />
                <input name="reason" required minLength={3} maxLength={300} placeholder="Reason (they see it), e.g. Your photos didn't reach us" aria-label="Reason" className={btn.input + ' min-w-[260px] flex-1'} />
                <button type="submit" className={btn.danger}>
                  Ask to resubmit
                </button>
              </form>
            ) : null}
            {canDecide && r.kind === 'overdue' ? (
              <p className="m-0 text-[12px] text-faint">This one has all its photos: review it from Waiting.</p>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
