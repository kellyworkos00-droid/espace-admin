'use client';

import { useEffect, useRef, useState } from 'react';

import { kes } from '@/lib/ops/format';

/** Counts up once on first view; reduced motion shows the final number. */
export function CountUp({ value, money }: { value: number; money?: boolean }) {
  const [shown, setShown] = useState(value);
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return setShown(value);
    done.current = true;
    if (typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches || value === 0) return setShown(value);
    const start = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / 700);
      setShown(Math.round(value * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    setShown(0);
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{money ? kes(shown) : shown.toLocaleString('en-KE')}</>;
}

/** Tiny line (with a 12% fill) or bars, 40 px tall. */
export function Sparkline({ data, bars, ariaLabel }: { data: number[]; bars?: boolean; ariaLabel?: string }) {
  const w = 200;
  const h = 40;
  const max = Math.max(1, ...data);
  if (!data.length) return <div style={{ height: h }} />;
  if (bars) {
    const n = Math.min(data.length, 8);
    const slice = data.slice(-n);
    const bw = 14;
    const gap = (w - n * bw) / Math.max(1, n);
    return (
      <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={h} role="img" aria-label={ariaLabel}>
        {slice.map((v, i) => {
          const bh = Math.max(2, (v / max) * (h - 4));
          return <rect key={i} x={gap / 2 + i * (bw + gap)} y={h - bh} width={bw} height={bh} rx="2" fill={i === slice.length - 1 ? '#6FE0B8' : '#1E6B55'} />;
        })}
      </svg>
    );
  }
  const step = data.length > 1 ? w / (data.length - 1) : w;
  const pts = data.map((v, i) => `${(i * step).toFixed(1)} ${(h - 4 - (v / max) * (h - 8)).toFixed(1)}`);
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={h} role="img" aria-label={ariaLabel}>
      <path d={`M${pts.join(' L')} L${w} ${h} L0 ${h}Z`} fill="#6FE0B8" fillOpacity="0.12" />
      <path d={`M${pts.join(' L')}`} fill="none" stroke="#6FE0B8" strokeWidth="2" />
    </svg>
  );
}

export function KpiCard({
  label,
  value,
  money,
  changePct,
  goodWhenUp = true,
  note,
  series,
  bars,
  href,
}: {
  label: string;
  value: number;
  money?: boolean;
  changePct?: number | null;
  goodWhenUp?: boolean;
  note?: string;
  series?: number[];
  bars?: boolean;
  href?: string;
}) {
  const up = (changePct ?? 0) >= 0;
  const good = changePct === null || changePct === undefined ? true : up === goodWhenUp;
  const body = (
    <>
      <div className="flex justify-between gap-2">
        <span className="text-muted">{label}</span>
        {changePct !== undefined && changePct !== null ? (
          <span className={`num font-semibold ${good ? 'text-green-light' : 'text-amber'}`}>
            {up ? '▲' : '▼'} {Math.abs(changePct)}%
          </span>
        ) : note ? (
          <span className="num text-muted">{note}</span>
        ) : null}
      </div>
      <span className="num text-[28px] font-semibold tracking-[-0.01em]">
        <CountUp value={value} money={money} />
      </span>
      {series ? <Sparkline data={series} bars={bars} ariaLabel={`${label} over the period`} /> : null}
    </>
  );
  const cls = 'flex flex-col gap-2 rounded-[12px] border border-border bg-card p-4 no-underline text-text';
  return href ? (
    <a href={href} className={`${cls} hover:bg-[#0f0f0f]`}>
      {body}
    </a>
  ) : (
    <div className={cls}>{body}</div>
  );
}
