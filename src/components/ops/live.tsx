'use client';

import { createClient, type RealtimeChannel } from '@supabase/supabase-js';
import { useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

import type { OpsCounts } from '@/lib/ops/data';

/**
 * Live counts and activity. Listens on the private Realtime topic 'ops'
 * (admins only; the database broadcasts "something changed in <table>", no
 * row data), then refetches the counts from the server. Falls back to polling
 * every 30 s when Realtime is unavailable (e.g. the local preview).
 */
type Live = { counts: OpsCounts | null; connected: boolean; lastEvent: { table: string; at: number } | null };
const Ctx = createContext<Live>({ counts: null, connected: false, lastEvent: null });

export function useLive() {
  return useContext(Ctx);
}

export function LiveProvider({ initial, url, anonKey, refreshOn = [], children }: { initial: OpsCounts | null; url: string; anonKey: string; refreshOn?: string[]; children: ReactNode }) {
  const [counts, setCounts] = useState<OpsCounts | null>(initial);
  const [connected, setConnected] = useState(false);
  const [lastEvent, setLastEvent] = useState<Live['lastEvent']>(null);
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refetch = useCallback(async () => {
    const res = await fetch('/api/ops/counts', { cache: 'no-store' }).catch(() => null);
    if (res?.ok) setCounts(await res.json());
  }, []);

  useEffect(() => {
    let channel: RealtimeChannel | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;
    (async () => {
      const tokenRes = await fetch('/api/ops/token', { cache: 'no-store' }).catch(() => null);
      const token = tokenRes?.ok ? ((await tokenRes.json()) as { token: string | null }).token : null;
      if (!token || !url || !anonKey || cancelled) {
        poll = setInterval(refetch, 30_000);
        return;
      }
      const client = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
      await client.realtime.setAuth(token);
      channel = client
        .channel('ops', { config: { private: true } })
        .on('broadcast', { event: 'change' }, ({ payload }) => {
          const table = String((payload as { table?: string })?.table ?? '');
          setLastEvent({ table, at: Date.now() });
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => {
            void refetch();
            if (refreshOn.includes(table) || refreshOn.includes('*')) router.refresh();
          }, 800);
        })
        .subscribe((status) => {
          setConnected(status === 'SUBSCRIBED');
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            if (!poll) poll = setInterval(refetch, 30_000);
          }
        });
    })();
    return () => {
      cancelled = true;
      if (poll) clearInterval(poll);
      if (channel) void channel.unsubscribe();
    };
  }, [url, anonKey, refetch, router, refreshOn]);

  return <Ctx.Provider value={{ counts, connected, lastEvent }}>{children}</Ctx.Provider>;
}
