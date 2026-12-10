import Link from 'next/link';
import type { ReactNode } from 'react';

/**
 * Small building blocks of the pure-black ops design system. Server-safe
 * (no hooks): Pill, StatusDot, Kbd, Card, ActionCard, MoneyRow, SafetyCheck,
 * Stepper, Tabs, Section label, Empty state, Button styles.
 */

export type Tone = 'green' | 'amber' | 'red' | 'grey' | 'ink';

const PILL: Record<Tone, string> = {
  green: 'bg-green-soft text-green-light',
  amber: 'bg-amber-soft text-amber',
  red: 'bg-red-soft text-red',
  grey: 'bg-raised text-muted',
  ink: 'bg-raised text-text',
};

export function Pill({ tone = 'grey', children, className = '' }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={`inline-flex items-center gap-1 rounded-[6px] px-2 py-[2px] text-xs whitespace-nowrap ${PILL[tone]} ${className}`}>{children}</span>;
}

/** A solid count badge (the red one is for Verifications only). */
export function CountBadge({ n, tone = 'grey' }: { n: number | string; tone?: 'grey' | 'red' }) {
  return (
    <span className={`num rounded-[10px] px-[7px] text-[11px] font-semibold ${tone === 'red' ? 'bg-red text-black' : 'bg-border text-muted'}`}>{n}</span>
  );
}

export function StatusDot({ tone = 'green', label }: { tone?: 'green' | 'amber' | 'red' | 'grey'; label?: string }) {
  const c = { green: 'bg-green', amber: 'bg-amber', red: 'bg-red', grey: 'bg-faint' }[tone];
  return <span aria-label={label} role={label ? 'img' : undefined} className={`inline-block h-[7px] w-[7px] shrink-0 rounded-full ${c}`} />;
}

export function Kbd({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <kbd className={`ops-kbd ${className}`}>{children}</kbd>;
}

export function Card({ children, className = '', as: As = 'div', label }: { children: ReactNode; className?: string; as?: 'div' | 'section' | 'aside'; label?: string }) {
  return (
    <As aria-label={label} className={`rounded-[12px] border border-border bg-card ${className}`}>
      {children}
    </As>
  );
}

export function CardTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="m-0 text-[14px] font-semibold">{children}</h2>
      {right}
    </div>
  );
}

export function SectionLabel({ children, tone = 'muted' }: { children: ReactNode; tone?: 'muted' | 'red' | 'amber' | 'green' }) {
  const c = { muted: 'text-muted', red: 'text-red', amber: 'text-amber', green: 'text-green-light' }[tone];
  return <span className={`label-caps ${c}`}>{children}</span>;
}

/** "Needs you now" cards on the Command centre. */
export function ActionCard({
  href,
  label,
  tone = 'muted',
  value,
  cta,
  urgent,
}: {
  href: string;
  label: string;
  tone?: 'muted' | 'red' | 'amber' | 'green';
  value: ReactNode;
  cta: string;
  urgent?: boolean;
}) {
  return (
    <Link
      href={href}
      className={`flex flex-col gap-1.5 rounded-[12px] border bg-card p-[14px] no-underline transition-colors hover:bg-[#0f0f0f] ${urgent ? 'border-red-line' : 'border-border'}`}
    >
      <SectionLabel tone={tone}>{label}</SectionLabel>
      <span className="num text-[22px] font-semibold text-text">{value}</span>
      <span className="text-muted">{cta} →</span>
    </Link>
  );
}

/** A label / amount line in a money breakdown. */
export function MoneyRow({ label, value, strong, tone, border }: { label: ReactNode; value: ReactNode; strong?: boolean; tone?: 'amber' | 'green' | 'red'; border?: boolean }) {
  const c = tone === 'amber' ? 'text-amber' : tone === 'green' ? 'text-green-light' : tone === 'red' ? 'text-red' : '';
  return (
    <div className={`num flex justify-between gap-3 ${border ? 'border-t border-border pt-2' : ''} ${strong ? 'font-semibold' : ''}`}>
      <span className={strong ? '' : 'text-muted'}>{label}</span>
      <span className={c}>{value}</span>
    </div>
  );
}

/** One safety / risk check: ✓ in green or ✗ in red (warn = amber). */
export function SafetyCheck({ label, ok, value, warn }: { label: ReactNode; ok: boolean; value?: ReactNode; warn?: boolean }) {
  const tone = ok ? 'text-green' : warn ? 'text-amber' : 'text-red';
  return (
    <div className={`num flex justify-between gap-3 rounded-[8px] ${!ok && warn ? 'bg-amber-soft px-[10px] py-2' : !ok ? 'bg-red-soft px-[10px] py-2' : ''}`}>
      <span className={ok ? 'text-muted' : tone}>{label}</span>
      <span className={tone}>
        {value ? <>{value} </> : null}
        {ok ? '✓' : warn ? 'Review' : '✗'}
      </span>
    </div>
  );
}

/** "1 Amount — 2 Confirm — 3 Done". */
export function Stepper({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="num m-0 flex list-none items-center gap-2 p-0" aria-label="Steps">
      {steps.map((s, i) => (
        <li key={s} className="flex items-center gap-2" aria-current={i + 1 === current ? 'step' : undefined}>
          {i > 0 ? <span className="text-line" aria-hidden="true">—</span> : null}
          <span className={i + 1 === current ? 'font-semibold text-text' : 'text-dim'}>
            {i + 1} {s}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Tabs as links (filters live in the URL). */
export function Tabs({ items, label }: { items: { href: string; label: string; count?: number | null; active?: boolean; tone?: 'red' }[]; label: string }) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-1">
      {items.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={t.active ? 'page' : undefined}
          className={`rounded-[6px] px-[10px] py-[5px] no-underline ${
            t.active ? 'bg-text font-semibold text-black' : t.tone === 'red' ? 'text-red hover:bg-raised' : 'text-muted hover:bg-raised hover:text-text'
          }`}
        >
          {t.label}
          {t.count !== undefined && t.count !== null ? <span className="num"> {t.count}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

/** Range tabs 7d · 30d · 90d. */
export function RangeTabs({ base, value }: { base: string; value: number }) {
  return (
    <div role="group" aria-label="Date range" className="flex overflow-hidden rounded-[8px] border border-border">
      {[7, 30, 90].map((d) => (
        <Link
          key={d}
          href={`${base}${base.includes('?') ? '&' : '?'}range=${d}`}
          aria-current={value === d ? 'true' : undefined}
          className={`px-[10px] py-[6px] no-underline ${value === d ? 'bg-text font-semibold text-black' : 'bg-black text-muted hover:text-text'}`}
        >
          {d}d
        </Link>
      ))}
    </div>
  );
}

export function Empty({ title, line }: { title: string; line?: string }) {
  return (
    <div className="flex flex-col items-center gap-1 px-6 py-10 text-center">
      <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#2BB38A" strokeWidth="1.6" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M8 12.5l2.5 2.5L16 9.5" />
      </svg>
      <span className="font-semibold">{title}</span>
      {line ? <span className="text-muted">{line}</span> : null}
    </div>
  );
}

export function ErrorNote({ what, error }: { what: string; error: string }) {
  return (
    <div role="alert" className="rounded-[8px] border border-red-line bg-red-soft px-3 py-2 text-red">
      Couldn’t load {what}: {error.slice(0, 200)}{' '}
      <a href="" className="font-semibold underline">
        Retry
      </a>
    </div>
  );
}

export const btn = {
  primary: 'inline-flex items-center justify-center gap-2 rounded-[8px] border-0 bg-green px-[14px] py-[9px] font-semibold text-black no-underline cursor-pointer hover:brightness-110 disabled:cursor-not-allowed disabled:bg-border disabled:text-muted',
  secondary: 'inline-flex items-center justify-center gap-2 rounded-[8px] border border-line bg-black px-[14px] py-[9px] text-text no-underline cursor-pointer hover:bg-raised disabled:cursor-not-allowed disabled:text-faint',
  danger: 'inline-flex items-center justify-center gap-2 rounded-[8px] border border-red-line bg-black px-[14px] py-[9px] text-red no-underline cursor-pointer hover:bg-red-soft disabled:cursor-not-allowed disabled:opacity-50',
  input: 'rounded-[8px] border border-border bg-black px-[10px] py-[7px] text-text placeholder:text-faint',
};

export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  return (
    <div
      aria-hidden="true"
      style={{ width: size, height: size }}
      className="flex shrink-0 items-center justify-center rounded-full bg-border text-[13px] font-bold text-text"
    >
      {name}
    </div>
  );
}
