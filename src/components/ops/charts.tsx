'use client';

import { Area, Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { kes } from '@/lib/ops/format';

/**
 * Charts on black: 2 px lines in green-light with a 12% fill, #1C1C1C
 * gridlines, muted axis labels, raised-card tooltips, always a legend, and a
 * visually hidden data table for screen readers.
 */

const AXIS = { stroke: '#1C1C1C', tick: { fill: '#A1A1A1', fontSize: 11 }, tickLine: false };
const short = (v: number) => (Math.abs(v) >= 1000 ? `${Math.round(v / 100) / 10}k` : String(v));
const dayLabel = (d: string) => new Date(`${d}T12:00:00+03:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Africa/Nairobi' });

function TooltipCard({ active, payload, label }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-[8px] border border-border bg-raised px-3 py-2 text-xs">
      <div className="mb-1 text-muted">{label ? dayLabel(label) : ''}</div>
      {payload.map((p) => (
        <div key={p.name} className="num flex justify-between gap-4">
          <span style={{ color: p.color }}>{p.name}</span>
          <span>{kes(p.value)}</span>
        </div>
      ))}
    </div>
  );
}

function SrTable({ caption, rows, cols }: { caption: string; rows: Record<string, number | string>[]; cols: { key: string; label: string }[] }) {
  return (
    <table className="sr-only">
      <caption>{caption}</caption>
      <thead>
        <tr>
          {cols.map((c) => (
            <th key={c.key}>{c.label}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            {cols.map((c) => (
              <td key={c.key}>{typeof r[c.key] === 'number' ? kes(r[c.key] as number) : r[c.key]}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Command centre: rentals + short stays (stacked areas) and net revenue (line). */
export function RevenueChart({ data }: { data: { day: string; rentals: number; stays: number; commercial: number; net: number }[] }) {
  const rows = data.map((d) => ({ ...d, rentals: d.rentals + d.commercial }));
  return (
    <div>
      <div className="h-[220px]" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: -8 }}>
            <CartesianGrid stroke="#1C1C1C" vertical={false} />
            <XAxis dataKey="day" {...AXIS} tickFormatter={dayLabel} minTickGap={40} />
            <YAxis {...AXIS} tickFormatter={short} width={44} />
            <Tooltip content={<TooltipCard />} cursor={{ stroke: '#2A2A2A' }} />
            <Legend wrapperStyle={{ color: '#A1A1A1', fontSize: 12 }} iconType="square" />
            <Area type="monotone" dataKey="rentals" name="Rentals" stackId="g" stroke="#1E8F6E" strokeWidth={2} fill="#1E8F6E" fillOpacity={0.35} isAnimationActive />
            <Area type="monotone" dataKey="stays" name="Short stays" stackId="g" stroke="#7CE3C0" strokeWidth={2} fill="#7CE3C0" fillOpacity={0.12} isAnimationActive />
            <Line type="monotone" dataKey="net" name="Net revenue" stroke="#F5B547" strokeWidth={2.5} dot={false} isAnimationActive />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <SrTable
        caption="Revenue and GMV per day"
        rows={data.map((d) => ({ day: d.day, rentals: d.rentals + d.commercial, stays: d.stays, net: d.net }))}
        cols={[{ key: 'day', label: 'Day' }, { key: 'rentals', label: 'Rentals' }, { key: 'stays', label: 'Short stays' }, { key: 'net', label: 'Net revenue' }]}
      />
    </div>
  );
}

/** Finance: daily net revenue (bars) vs eConfirm fees (line). */
export function DailyNetChart({ data }: { data: { day: string; net: number; fees: number }[] }) {
  return (
    <div>
      <div className="h-[210px]" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -8 }}>
            <CartesianGrid stroke="#1C1C1C" vertical={false} />
            <XAxis dataKey="day" {...AXIS} tickFormatter={dayLabel} minTickGap={40} />
            <YAxis {...AXIS} tickFormatter={short} width={44} />
            <Tooltip content={<TooltipCard />} cursor={{ fill: '#141414' }} />
            <Legend wrapperStyle={{ color: '#A1A1A1', fontSize: 12 }} iconType="square" />
            <Bar dataKey="net" name="Net revenue" fill="#1E8F6E" radius={[2, 2, 0, 0]} isAnimationActive />
            <Line type="monotone" dataKey="fees" name="eConfirm fees" stroke="#F5B547" strokeWidth={2} dot={false} isAnimationActive />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <SrTable caption="Daily net revenue and eConfirm fees" rows={data} cols={[{ key: 'day', label: 'Day' }, { key: 'net', label: 'Net revenue' }, { key: 'fees', label: 'eConfirm fees' }]} />
    </div>
  );
}
