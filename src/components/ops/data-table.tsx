import Link from 'next/link';
import type { ReactNode } from 'react';

import { btn } from './ui';

export type Column<T> = { key: string; label: string; align?: 'right'; width?: string; render: (row: T) => ReactNode };

/**
 * Server-rendered table: rows open a drawer by URL, search and paging live in
 * the URL (server-side pagination), so every view can be shared.
 */
export function DataTable<T>({
  columns,
  rows,
  rowHref,
  empty,
  page,
  pageSize,
  total,
  pageHref,
  minWidth = 760,
  activeKey,
  rowKey,
}: {
  columns: Column<T>[];
  rows: T[];
  rowHref: (row: T) => string;
  rowKey: (row: T) => string;
  empty: string;
  page?: number;
  pageSize?: number;
  total?: number | null;
  pageHref?: (page: number) => string;
  minWidth?: number;
  activeKey?: string | null;
}) {
  const cols = columns.map((c) => c.width ?? '1fr').join(' ');
  return (
    <div className="overflow-hidden rounded-[12px] border border-border bg-card">
      <div className="overflow-x-auto">
        <div className="num" style={{ minWidth }}>
          <div className="grid gap-3 border-b border-raised px-4 py-2.5 text-[12px] text-faint" style={{ gridTemplateColumns: cols }}>
            {columns.map((c) => (
              <span key={c.key} className={c.align === 'right' ? 'text-right' : ''}>
                {c.label}
              </span>
            ))}
          </div>
          {rows.length === 0 ? <div className="px-4 py-10 text-center text-muted">{empty}</div> : null}
          {rows.map((r) => (
            <Link
              key={rowKey(r)}
              href={rowHref(r)}
              scroll={false}
              className={`ops-row grid items-center gap-3 border-b border-raised px-4 py-2.5 text-text no-underline ${activeKey === rowKey(r) ? 'bg-green-soft' : ''}`}
              style={{ gridTemplateColumns: cols }}
            >
              {columns.map((c) => (
                <span key={c.key} className={`min-w-0 truncate ${c.align === 'right' ? 'text-right' : ''}`}>
                  {c.render(r)}
                </span>
              ))}
            </Link>
          ))}
        </div>
      </div>
      {total !== undefined && total !== null && pageSize && pageHref && total > pageSize ? (
        <div className="flex items-center justify-between px-4 py-3 text-muted">
          <span className="num">
            {(page ?? 0) * pageSize + 1}–{Math.min(((page ?? 0) + 1) * pageSize, total)} of {total}
          </span>
          <div className="flex gap-2">
            {(page ?? 0) > 0 ? (
              <Link href={pageHref((page ?? 0) - 1)} className={btn.secondary + ' py-1.5'}>
                Previous
              </Link>
            ) : null}
            {((page ?? 0) + 1) * pageSize < total ? (
              <Link href={pageHref((page ?? 0) + 1)} className={btn.secondary + ' py-1.5'}>
                Next
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Search box that submits to the page's own URL. */
export function SearchForm({ action, q, placeholder, hidden = {} }: { action: string; q: string; placeholder: string; hidden?: Record<string, string> }) {
  return (
    <form action={action} className="flex">
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <label className="flex">
        <span className="sr-only">{placeholder}</span>
        <input name="q" defaultValue={q} placeholder={placeholder} className={btn.input + ' w-[240px]'} />
      </label>
    </form>
  );
}
