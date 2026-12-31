'use client';

import { Command } from 'cmdk';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import type { SearchResult } from '@/lib/ops/data';

const PAGES = [
  ['Command centre', '/'],
  ['Verifications', '/verifications'],
  ['Listings review', '/listings-review'],
  ['Issues & refunds', '/issues'],
  ['Support', '/support'],
  ['Finance', '/finance'],
  ['Payouts', '/payouts'],
  ['Withdraw revenue', '/withdraw'],
  ['Bookings', '/bookings'],
  ['Listings', '/listings'],
  ['People', '/people'],
  ['Reviews', '/reviews'],
  ['Growth', '/growth'],
  ['System health', '/health'],
  ['Notifications', '/notifications'],
  ['Settings', '/settings'],
  ['Matatu stages', '/stages'],
  ['Audit log', '/audit'],
] as const;

const ACTIONS = [
  ['Approve next verification', '/verifications?next=1'],
  ['Withdraw revenue', '/withdraw'],
  ['Open finance', '/finance'],
  ['Review refunds in their window', '/issues?tab=window'],
] as const;

/** ⌘K / Ctrl+K: people, bookings (ID or M-Pesa code), listings, pages and actions. */
export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<SearchResult | null>(null);
  const router = useRouter();
  const seq = useRef(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('ops:palette', onOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('ops:palette', onOpen);
    };
  }, []);

  useEffect(() => {
    if (q.trim().length < 2) return setFound(null);
    const id = ++seq.current;
    const t = setTimeout(async () => {
      const res = await fetch(`/api/ops/search?q=${encodeURIComponent(q.trim())}`, { cache: 'no-store' }).catch(() => null);
      if (res?.ok && id === seq.current) setFound(await res.json());
    }, 180);
    return () => clearTimeout(t);
  }, [q]);

  const go = (href: string) => {
    setOpen(false);
    setQ('');
    router.push(href);
  };

  const item = 'flex cursor-pointer items-center justify-between gap-3 rounded-[6px] px-3 py-2 text-text aria-selected:bg-raised';
  const group = '[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:tracking-[0.06em] [&_[cmdk-group-heading]]:text-dim';

  return (
    <Command.Dialog
      open={open}
      onOpenChange={setOpen}
      label="Search or jump to"
      shouldFilter={false}
      overlayClassName="fixed inset-0 z-50 bg-black/60"
      contentClassName="fixed top-[12vh] left-1/2 z-50 w-[min(640px,92vw)] -translate-x-1/2 overflow-hidden rounded-[12px] border border-border bg-card text-[13px] shadow-none"
    >
      <Command.Input
        value={q}
        onValueChange={setQ}
        placeholder="Search people, bookings (ID or M-Pesa code), listings, pages…"
        className="w-full border-0 border-b border-border bg-transparent px-4 py-3.5 text-[14px] text-text outline-none placeholder:text-faint"
      />
      <Command.List className="max-h-[60vh] overflow-y-auto p-1.5">
        <Command.Empty className="px-3 py-6 text-center text-muted">No matches.</Command.Empty>
        {found?.people.length ? (
          <Command.Group heading="PEOPLE" className={group}>
            {found.people.map((p) => (
              <Command.Item key={p.id} value={`p-${p.id}`} onSelect={() => go(`/people?open=${p.id}`)} className={item}>
                <span>{p.name || p.email}</span>
                <span className="text-muted">{p.role}</span>
              </Command.Item>
            ))}
          </Command.Group>
        ) : null}
        {found?.bookings.length ? (
          <Command.Group heading="BOOKINGS" className={group}>
            {found.bookings.map((b) => (
              <Command.Item key={b.id} value={`b-${b.id}`} onSelect={() => go(`/bookings?open=${b.id}`)} className={item}>
                <span className="num">#{b.short}</span>
                <span className="text-muted">{b.listing}</span>
              </Command.Item>
            ))}
          </Command.Group>
        ) : null}
        {found?.listings.length ? (
          <Command.Group heading="LISTINGS" className={group}>
            {found.listings.map((l) => (
              <Command.Item key={l.id} value={`l-${l.id}`} onSelect={() => go(`/listings?open=${encodeURIComponent(l.id)}`)} className={item}>
                <span>{l.title}</span>
                <span className="text-muted">{l.neighborhood}</span>
              </Command.Item>
            ))}
          </Command.Group>
        ) : null}
        <Command.Group heading="ACTIONS" className={group}>
          {ACTIONS.filter(([label]) => !q || label.toLowerCase().includes(q.toLowerCase())).map(([label, href]) => (
            <Command.Item key={label} value={`a-${label}`} onSelect={() => go(href)} className={item}>
              <span>{label}</span>
              <span className="text-muted">Action</span>
            </Command.Item>
          ))}
        </Command.Group>
        <Command.Group heading="PAGES" className={group}>
          {PAGES.filter(([label]) => !q || label.toLowerCase().includes(q.toLowerCase())).map(([label, href]) => (
            <Command.Item key={href} value={`g-${href}`} onSelect={() => go(href)} className={item}>
              <span>{label}</span>
            </Command.Item>
          ))}
        </Command.Group>
      </Command.List>
    </Command.Dialog>
  );
}
