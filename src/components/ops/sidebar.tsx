'use client';

import {
  Bell,
  Activity,
  Building,
  Calendar,
  Flag,
  House,
  Inbox,
  Landmark,
  List,
  Menu,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  TrendingUp,
  TriangleAlert,
  Users,
  Wallet,
  X,
  type LucideIcon,
  MapPin,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

import { canOpen, type OpsRole } from '@/lib/ops/session';

import { useLive } from './live';

type Item = { key: string; label: string; href: string; icon: LucideIcon; count?: 'verifications' | 'listings_review' | 'issues' | 'support' | 'payouts'; red?: boolean; dot?: boolean };

const SECTIONS: { title: string; items: Item[] }[] = [
  {
    title: 'TODAY',
    items: [
      { key: 'home', label: 'Command centre', href: '/', icon: House },
      { key: 'verify', label: 'Verifications', href: '/verifications', icon: ShieldCheck, count: 'verifications', red: true },
      { key: 'listings-review', label: 'Listings review', href: '/listings-review', icon: Flag, count: 'listings_review' },
      { key: 'issues', label: 'Issues & refunds', href: '/issues', icon: TriangleAlert, count: 'issues' },
      { key: 'support', label: 'Support', href: '/support', icon: Inbox, count: 'support' },
    ],
  },
  {
    title: 'MONEY',
    items: [
      { key: 'finance', label: 'Finance', href: '/finance', icon: Landmark },
      { key: 'payouts', label: 'Payouts', href: '/payouts', icon: Send, count: 'payouts' },
      { key: 'withdraw', label: 'Withdraw revenue', href: '/withdraw', icon: Wallet },
    ],
  },
  {
    title: 'MARKETPLACE',
    items: [
      { key: 'bookings', label: 'Bookings', href: '/bookings', icon: Calendar },
      { key: 'listings', label: 'Listings', href: '/listings', icon: Building },
      { key: 'people', label: 'People', href: '/people', icon: Users },
      { key: 'reviews', label: 'Reviews', href: '/reviews', icon: Star },
      { key: 'stages', label: 'Matatu stages', href: '/stages', icon: MapPin },
    ],
  },
  {
    title: 'INSIGHTS',
    items: [
      { key: 'growth', label: 'Growth', href: '/growth', icon: TrendingUp },
      { key: 'health', label: 'System health', href: '/health', icon: Activity, dot: true },
      { key: 'notifications', label: 'Notifications', href: '/notifications', icon: Bell },
      { key: 'settings', label: 'Settings', href: '/settings', icon: SlidersHorizontal },
      { key: 'audit', label: 'Audit log', href: '/audit', icon: List },
    ],
  },
];

function isActive(pathname: string, href: string) {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}

function Nav({ role, healthTone, collapsedAt1280, onNavigate }: { role: OpsRole; healthTone: 'green' | 'amber' | 'red'; collapsedAt1280: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const { counts } = useLive();
  const hide = collapsedAt1280 ? 'max-[1279px]:hidden' : '';
  return (
    <div className="flex flex-col gap-4">
      {SECTIONS.map((sec) => {
        const items = sec.items.filter((it) => canOpen(role, it.href));
        if (!items.length) return null;
        return (
          <div key={sec.title} className="flex flex-col gap-px">
            <span className={`px-2 pb-1.5 text-[11px] font-semibold tracking-[0.06em] text-dim ${hide}`}>{sec.title}</span>
            {items.map((it) => {
              const on = isActive(pathname, it.href);
              const n = it.count && counts ? counts[it.count] : 0;
              const Icon = it.icon;
              return (
                <Link
                  key={it.key}
                  href={it.href}
                  onClick={onNavigate}
                  aria-current={on ? 'page' : undefined}
                  title={it.label}
                  className={`flex items-center gap-2.5 rounded-[6px] px-2 py-[7px] no-underline ${
                    on ? 'bg-raised text-text shadow-[inset_2px_0_0_#2BB38A]' : 'text-muted hover:bg-[#0d0d0d] hover:text-text'
                  }`}
                >
                  <Icon size={16} strokeWidth={1.75} color={on ? '#F5F5F4' : '#8A8A8A'} aria-hidden="true" />
                  <span className={`flex-1 ${hide}`}>{it.label}</span>
                  {n ? (
                    <span className={`num rounded-[10px] px-[7px] text-[11px] font-semibold ${hide} ${it.red ? 'bg-red text-black' : 'bg-border text-muted'}`}>{n}</span>
                  ) : null}
                  {it.dot ? (
                    <span
                      aria-label={`System health ${healthTone}`}
                      className={`h-[7px] w-[7px] rounded-full ${hide} ${healthTone === 'green' ? 'bg-green' : healthTone === 'amber' ? 'bg-amber' : 'bg-red'}`}
                    />
                  ) : null}
                </Link>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

function Brand({ collapsed }: { collapsed?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 px-2 py-1">
      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] bg-green text-[15px] font-bold text-black">e</div>
      <div className={`flex flex-col ${collapsed ? 'max-[1279px]:hidden' : ''}`}>
        <span className="text-[14px] font-semibold text-text">E-Space</span>
        <span className="text-[11px] text-faint">Operations</span>
      </div>
    </div>
  );
}

function openPalette() {
  window.dispatchEvent(new CustomEvent('ops:palette'));
}

function SearchButton({ collapsed }: { collapsed?: boolean }) {
  return (
    <button
      type="button"
      onClick={openPalette}
      className="flex cursor-pointer items-center gap-2 rounded-[8px] border border-border bg-card px-2.5 py-2 text-left text-faint hover:text-text"
    >
      <Search size={14} strokeWidth={1.75} aria-hidden="true" />
      <span className={`flex-1 ${collapsed ? 'max-[1279px]:hidden' : ''}`}>Search or jump to</span>
      <span className={`rounded-[4px] border border-[#262626] px-[5px] text-[11px] text-muted ${collapsed ? 'max-[1279px]:hidden' : ''}`}>⌘K</span>
    </button>
  );
}

function Footer({ env, name, role, initials, collapsed, twoFactor }: { env: 'Production' | 'Staging' | 'Local'; name: string; role: string; initials: string; collapsed?: boolean; twoFactor: boolean }) {
  const envTone = env === 'Production' ? 'text-green' : env === 'Staging' ? 'text-amber' : 'text-muted';
  return (
    <div className="mt-auto flex flex-col gap-2.5 border-t border-border px-2 pt-3">
      <span className={`text-[11px] font-semibold ${envTone}`}>● {env}</span>
      <div className="flex items-center gap-2.5">
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-border text-[11px] font-semibold text-text">{initials}</div>
        <div className={`flex min-w-0 flex-col ${collapsed ? 'max-[1279px]:hidden' : ''}`}>
          <span className="truncate font-medium text-text">{name}</span>
          <span className="text-[11px] text-faint">{role} · 2FA {twoFactor ? 'on' : 'off'}</span>
        </div>
      </div>
      <form action="/api/logout" method="post" className={collapsed ? 'max-[1279px]:hidden' : ''}>
        <button type="submit" className="cursor-pointer border-0 bg-transparent p-0 text-[11px] text-faint hover:text-text">
          Sign out
        </button>
      </form>
    </div>
  );
}

export type SidebarProps = { role: OpsRole; roleLabel: string; name: string; initials: string; env: 'Production' | 'Staging' | 'Local'; healthTone: 'green' | 'amber' | 'red'; twoFactor: boolean };

/** 232 px on black; icons only under 1280 px; a top bar + menu under 768 px. */
export function Sidebar(props: SidebarProps) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);

  return (
    <>
      <nav
        aria-label="Main"
        className="sticky top-0 hidden h-screen w-[232px] shrink-0 flex-col gap-4 overflow-y-auto bg-black px-2.5 py-3.5 text-[13px] text-muted md:flex max-[1279px]:w-[60px]"
      >
        <Brand collapsed />
        <SearchButton collapsed />
        <Nav role={props.role} healthTone={props.healthTone} collapsedAt1280 />
        <Footer env={props.env} name={props.name} role={props.roleLabel} initials={props.initials} collapsed twoFactor={props.twoFactor} />
      </nav>

      {/* Phone: top bar with a menu. */}
      <div className="sticky top-0 z-30 flex items-center justify-between border-b border-border bg-black px-4 py-2.5 md:hidden">
        <Brand />
        <div className="flex gap-2">
          <button type="button" aria-label="Search" onClick={openPalette} className="flex h-9 w-9 items-center justify-center rounded-[8px] border border-border bg-black text-text">
            <Search size={16} strokeWidth={1.75} />
          </button>
          <button type="button" aria-label="Menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex h-9 w-9 items-center justify-center rounded-[8px] border border-border bg-black text-text">
            {open ? <X size={16} strokeWidth={1.75} /> : <Menu size={16} strokeWidth={1.75} />}
          </button>
        </div>
      </div>
      {open ? (
        <div className="fixed inset-0 top-[57px] z-30 flex flex-col gap-4 overflow-y-auto bg-black px-3 py-4 md:hidden">
          <Nav role={props.role} healthTone={props.healthTone} collapsedAt1280={false} onNavigate={() => setOpen(false)} />
          <Footer env={props.env} name={props.name} role={props.roleLabel} initials={props.initials} twoFactor={props.twoFactor} />
        </div>
      ) : null}
    </>
  );
}
