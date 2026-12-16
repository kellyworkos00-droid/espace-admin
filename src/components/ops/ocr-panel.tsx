'use client';

/**
 * "Details: typed vs read from the ID", filled from id_ocr_result (ID scanner
 * v2): per field what the person typed, what the phone read (numbers masked),
 * and ✓ / ✗; the MRZ check digits; front-vs-back; and the flags the scanner
 * raised. The reviewer still decides: nothing here approves anybody.
 */
import type { VerificationDetail, VerificationOcr } from '@/lib/ops/data';

import { Pill } from './ui';

type Mark = 'ok' | 'bad' | 'warn' | 'none';
const MARK: Record<Mark, { text: string; cls: string }> = {
  ok: { text: '✓', cls: 'text-green' },
  bad: { text: '✗', cls: 'text-red' },
  warn: { text: '~', cls: 'text-amber' },
  none: { text: '–', cls: 'text-muted' },
};

const KIND: Record<string, string> = { maisha_front: 'Maisha card', id2_front: '2nd generation ID', id_back: 'ID back', passport: 'Passport' };
const CHECK_LABEL: Record<string, string> = { document: 'number', birth: 'birth', expiry: 'expiry', composite: 'composite', personal: 'personal no.' };

const pct = (c: number | undefined) => (typeof c === 'number' ? `${Math.round(c * 100)}%` : '');
const date = (s: string | null | undefined) => (s ? new Date(`${s}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : null);

function Row({ label, typed, read, conf, mark }: { label: string; typed: string; read: string | null; conf?: number; mark: Mark }) {
  return (
    <>
      <span className="text-muted">{label}</span>
      <span>{typed}</span>
      <span className="text-muted">
        {read ?? 'Not read'}
        {read && conf !== undefined ? <span className="ml-1.5 text-[11px] opacity-70">{pct(conf)}</span> : null}
      </span>
      <span className={MARK[mark].cls} aria-label={mark}>
        {MARK[mark].text}
      </span>
    </>
  );
}

export function OcrDetails({ detail, ocr }: { detail: VerificationDetail; ocr: VerificationOcr }) {
  const f = ocr.fields ?? {};
  const nameMark: Mark = ocr.typed.name === 'match' ? 'ok' : ocr.typed.name === 'partial' ? 'warn' : f.fullName ? 'bad' : 'none';
  const numberMark: Mark = ocr.typed.number === true ? 'ok' : ocr.typed.number === false ? 'bad' : 'none';
  const birthMark: Mark = ocr.cross.birth === true ? 'ok' : ocr.cross.birth === false ? 'bad' : f.birth ? 'warn' : 'none';
  const expiryMark: Mark = ocr.card_kind === 'id2_front' ? 'ok' : ocr.expired ? 'bad' : f.expiry ? 'ok' : 'none';
  const mrzMark: Mark = !ocr.mrz ? 'none' : ocr.mrz.valid ? 'ok' : 'bad';
  const failed = ocr.mrz ? Object.entries(ocr.mrz.checks ?? {}).filter(([, ok]) => !ok).map(([k]) => CHECK_LABEL[k] ?? k) : [];
  const wiped = ocr.values_wiped;

  return (
    <div className="flex flex-col gap-2.5 rounded-[12px] border border-border bg-card p-3.5">
      <h2 className="m-0 text-[13px] font-semibold">
        Details: typed vs read from the ID{' '}
        <span className="font-normal text-muted">· read on the phone{ocr.card_kind ? ` · ${KIND[ocr.card_kind] ?? ocr.card_kind}` : ''}</span>
      </h2>
      <div className="num grid grid-cols-[96px_1fr_1fr_24px] items-center gap-x-2.5 gap-y-2">
        <span className="text-[11px] uppercase tracking-wide text-muted" />
        <span className="text-[11px] uppercase tracking-wide text-muted">Typed</span>
        <span className="text-[11px] uppercase tracking-wide text-muted">Read</span>
        <span />
        <Row label="Name" typed={detail.full_name ?? '—'} read={wiped ? '(deleted)' : (f.fullName?.value ?? null)} conf={f.fullName?.confidence} mark={nameMark} />
        <Row label="ID number" typed={detail.id_number_masked || '—'} read={wiped ? '(deleted)' : (f.idNumber?.value ?? null)} conf={f.idNumber?.confidence} mark={numberMark} />
        <Row label="Date of birth" typed="—" read={wiped ? '(deleted)' : date(f.birth?.value)} conf={f.birth?.confidence} mark={birthMark} />
        <Row label="Sex" typed="—" read={wiped ? '(deleted)' : (f.sex?.value ?? null)} conf={f.sex?.confidence} mark={f.sex ? 'ok' : 'none'} />
        <Row
          label="Expiry"
          typed="—"
          read={ocr.card_kind === 'id2_front' ? 'No expiry (2nd gen)' : wiped ? '(deleted)' : date(f.expiry?.value)}
          conf={ocr.card_kind === 'id2_front' ? undefined : f.expiry?.confidence}
          mark={expiryMark}
        />
        <Row
          label="MRZ"
          typed="—"
          read={!ocr.mrz ? (detail.id_type === 'passport' || detail.id_type === 'national_id' ? 'Not read' : 'None on this document') : ocr.mrz.valid ? `${ocr.mrz.kind} · all check digits pass` : `${ocr.mrz.kind} · failed: ${failed.join(', ')}`}
          mark={mrzMark}
        />
        {ocr.cross.number != null || ocr.cross.birth != null ? (
          <Row
            label="Front vs back"
            typed="—"
            read={[ocr.cross.number == null ? null : `number ${ocr.cross.number ? 'same' : 'DIFFERENT'}`, ocr.cross.birth == null ? null : `birth ${ocr.cross.birth ? 'same' : 'DIFFERENT'}`].filter(Boolean).join(' · ')}
            mark={ocr.cross.number === false || ocr.cross.birth === false ? 'bad' : 'ok'}
          />
        ) : null}
      </div>
      <div className="flex flex-wrap gap-1.5 text-[12px]">
        {ocr.suspected_tamper ? <Pill tone="red" className="whitespace-normal">Suspected tamper: MRZ or front/back don’t agree. Check closely.</Pill> : null}
        {ocr.expired ? <Pill tone="red">Expired ID</Pill> : null}
        {ocr.needs_manual_check ? <Pill tone="amber" className="whitespace-normal">needs_manual_check: “Use this photo anyway” was used</Pill> : null}
        {detail.duplicate?.length ? (
          <Pill tone="red">ID number used on another account ({detail.duplicate.map((d) => d.name).join(', ')})</Pill>
        ) : (
          <Pill tone="grey">No duplicate ID found</Pill>
        )}
        <Pill tone="grey">
          Tries: front {ocr.attempts.front ?? 0}
          {ocr.attempts.back ? ` · back ${ocr.attempts.back}` : ''}
        </Pill>
        <Pill tone="grey">Outline: {ocr.outline.front === 'edges' ? 'card edges' : ocr.outline.front === 'text' ? 'from the text' : 'gold frame'}</Pill>
        {detail.previous.length ? <Pill tone="grey">{detail.previous.length} earlier attempt{detail.previous.length > 1 ? 's' : ''}</Pill> : null}
      </div>
    </div>
  );
}
