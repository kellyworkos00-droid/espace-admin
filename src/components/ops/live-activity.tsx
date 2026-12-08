'use client';

import { useEffect, useRef, useState } from 'react';

import type { ActivityItem } from '@/lib/ops/data';
import { clock, kes } from '@/lib/ops/format';

import { useLive } from './live';

/** "● Live": refetches when the database says something changed; new items slide in. */
export function LiveActivity({ initial }: { initial: ActivityItem[] }) {
  const [items, setItems] = useState(initial);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const { lastEvent, connected } = useLive();
  const seen = useRef(new Set(initial.map((i) => `${i.kind}:${i.ref}:${i.at}`)));

  useEffect(() => {
    if (!lastEvent) return;
    const t = setTimeout(async () => {
      const res = await fetch('/api/ops/activity', { cache: 'no-store' }).catch(() => null);
      if (!res?.ok) return;
      const next = (await res.json()) as ActivityItem[];
      const added = new Set<string>();
      for (const i of next) {
        const k = `${i.kind}:${i.ref}:${i.at}`;
        if (!seen.current.has(k)) {
          added.add(k);
          seen.current.add(k);
        }
      }
      setFresh(added);
      setItems(next);
    }, 900);
    return () => clearTimeout(t);
  }, [lastEvent]);

  return (
    <section className="flex flex-col gap-2.5 rounded-[12px] border border-border bg-card p-4" aria-live="polite">
      <div className="flex items-center justify-between">
        <h2 className="m-0 text-[14px] font-semibold">Live activity</h2>
        <span className={`text-[11px] ${connected ? 'text-green' : 'text-faint'}`}>● {connected ? 'Live' : 'Updates every 30 s'}</span>
      </div>
      <div className="num flex flex-col gap-2.5">
        {items.length === 0 ? <span className="text-muted">Nothing yet today.</span> : null}
        {items.map((i) => {
          const k = `${i.kind}:${i.ref}:${i.at}`;
          return (
            <div key={k} className={`flex gap-2.5 rounded-[6px] ${fresh.has(k) ? 'ops-slide-in' : ''}`}>
              <span className="w-[42px] shrink-0 text-faint">{clock(i.at)}</span>
              <span>
                {i.text}
                {i.amount_kes ? (
                  <>
                    {' '}
                    · <b>{kes(i.amount_kes)}</b>
                  </>
                ) : null}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
