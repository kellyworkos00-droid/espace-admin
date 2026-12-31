'use client';

import { ChevronLeft, Maximize2, RotateCw, Sun, ZoomIn } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { VerificationDetail, VerificationOcr, VerificationQueue } from '@/lib/ops/data';
import { age, clock, initials, kes, roleLabel, waitTone } from '@/lib/ops/format';
import type { IdImage } from '@/lib/ops/verify';

import { OcrDetails } from './ocr-panel';
import { Kbd, Pill } from './ui';

const CHECKS = [
  { key: 'name', label: 'Name matches', short: 'Name' },
  { key: 'number', label: 'ID number matches', short: 'Number' },
  { key: 'face', label: 'Face matches selfie', short: 'Face' },
  { key: 'not_expired', label: 'Not expired', short: 'Not expired' },
  { key: 'not_edited', label: 'No signs of editing', short: 'No edits' },
  { key: 'live_selfie', label: 'Live selfie (blink)', short: 'Live selfie' },
] as const;

const REJECTS = [
  { code: 'blurry', label: 'Blurry', message: 'Your ID photo was blurry.' },
  { code: 'glare', label: 'Glare', message: 'There was glare covering part of your ID.' },
  { code: 'cut_off', label: 'Cut off', message: 'Part of your ID was outside the photo.' },
  { code: 'name_mismatch', label: 'Name doesn’t match', message: 'The name you typed doesn’t match your ID.' },
  { code: 'face_mismatch', label: 'Face doesn’t match', message: 'The selfie doesn’t look like the ID photo.' },
  { code: 'expired', label: 'Expired', message: 'This document has expired.' },
  { code: 'suspected_fake', label: 'Suspected fake', message: 'We couldn’t verify this document. Please contact support.' },
] as const;

const DOC: Record<string, string> = { national_id: 'National ID', passport: 'Passport', driving_licence: 'Driving licence', alien_id: 'Alien ID' };

type Pending = { id: string; name: string; decision: 'approve' | 'reject'; reason?: string; note?: string; checklist: Record<string, boolean>; sendAt: number };

function mmss(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** One ID image with zoom, rotate, brightness and full screen; or a clear error when missing. */
function IdFigure({ img, big, now, zoomed, onZoom }: { img: IdImage; big?: boolean; now: number; zoomed: boolean; onZoom: () => void }) {
  const [rot, setRot] = useState(0);
  const [bright, setBright] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const tool = 'flex h-7 w-7 cursor-pointer items-center justify-center rounded-[6px] border-0 bg-transparent text-text hover:bg-border';
  return (
    <figure className={`m-0 flex flex-col gap-2 rounded-[12px] border border-border bg-card p-2.5 ${big ? 'md:col-span-2' : ''}`}>
      <div className="flex items-center justify-between">
        <figcaption className="font-semibold">{img.label}</figcaption>
        {img.url ? (
          <div className="flex gap-0.5">
            <button type="button" className={tool} aria-label={`Zoom ${img.label}`} aria-pressed={zoomed} onClick={onZoom}>
              <ZoomIn size={14} strokeWidth={1.75} />
            </button>
            <button type="button" className={tool} aria-label={`Rotate ${img.label}`} onClick={() => setRot((r) => (r + 90) % 360)}>
              <RotateCw size={14} strokeWidth={1.75} />
            </button>
            <button type="button" className={tool} aria-label={`Brightness ${img.label}`} aria-pressed={bright} onClick={() => setBright((b) => !b)}>
              <Sun size={14} strokeWidth={1.75} />
            </button>
            <button type="button" className={tool} aria-label={`Full screen ${img.label}`} onClick={() => ref.current?.requestFullscreen?.()}>
              <Maximize2 size={14} strokeWidth={1.75} />
            </button>
          </div>
        ) : null}
      </div>
      <div ref={ref} className={`relative overflow-hidden rounded-[10px] bg-[#161616] ${big ? 'aspect-[1.58]' : 'aspect-[1.58]'}`} style={{ touchAction: 'pinch-zoom' }}>
        {img.url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={img.url}
            alt={img.label}
            draggable={false}
            className="h-full w-full object-contain transition-transform"
            style={{ transform: `rotate(${rot}deg) scale(${zoomed ? 2 : 1})`, filter: bright ? 'brightness(1.5) contrast(1.15)' : undefined, cursor: zoomed ? 'zoom-out' : 'zoom-in' }}
            onClick={onZoom}
          />
        ) : (
          <div className="flex h-full items-center justify-center p-4 text-center text-red">Not uploaded. Ask the user to retake.</div>
        )}
        {img.url ? (
          <span suppressHydrationWarning className="num absolute right-2 bottom-2 rounded-[6px] bg-black/70 px-2 py-0.5 text-[11px] text-muted">Signed image · expires in {mmss(img.expiresAt - now)}</span>
        ) : null}
      </div>
    </figure>
  );
}

export function VerificationRoom({
  tab,
  counts,
  avgReviewSeconds,
  rows,
  detail,
  images: initialImages,
  ocr = null,
  rewardsWaiting,
  canDecide,
  stuckCount = null,
}: {
  tab: 'waiting' | 'approved' | 'rejected';
  counts: VerificationQueue['counts'];
  avgReviewSeconds: number | null;
  rows: VerificationQueue['rows'];
  detail: VerificationDetail | null;
  images: IdImage[];
  /** ID scanner v2's read (null for older submissions). */
  ocr?: VerificationOcr | null;
  rewardsWaiting: number;
  canDecide: boolean;
  /** Verifications > Stuck: how many the safety check found (null when it could not run). */
  stuckCount?: number | null;
}) {
  const router = useRouter();
  const [images, setImages] = useState(initialImages);
  // Cropped card by default; the scanner's original photo on request (signed + logged then).
  const [showOriginal, setShowOriginal] = useState(false);
  const [originals, setOriginals] = useState<IdImage[]>([]);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [reason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [zoom, setZoom] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [pending, setPending] = useState<Pending | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const rejectRef = useRef<HTMLDivElement>(null);
  const pendingRef = useRef<Pending | null>(null);
  pendingRef.current = pending;

  // A new submission: fresh images, empty checklist.
  useEffect(() => {
    setImages(initialImages);
    setShowOriginal(false);
    setOriginals([]);
    setChecked({});
    setReason(null);
    setNote('');
    setZoom(null);
  }, [detail?.id, initialImages]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Re-sign the images 30 s before they expire.
  useEffect(() => {
    if (!detail || !images.some((i) => i.url)) return;
    const soonest = Math.min(...images.filter((i) => i.url).map((i) => i.expiresAt));
    if (soonest - now > 30_000) return;
    let cancelled = false;
    void fetch(`/api/ops/verifications?id=${detail.id}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!cancelled && j?.images) setImages(j.images);
      });
    return () => {
      cancelled = true;
    };
  }, [now, detail, images]);

  const send = useCallback(
    async (p: Pending, keepalive = false) => {
      const res = await fetch('/api/ops/verifications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive,
        body: JSON.stringify({ id: p.id, decision: p.decision, reason: p.reason, note: p.note, checklist: p.checklist }),
      }).catch(() => null);
      if (keepalive) return;
      const j = res ? await res.json().catch(() => ({})) : {};
      if (!res || !res.ok) {
        setHidden((h) => {
          const n = new Set(h);
          n.delete(p.id);
          return n;
        });
        setToast(`Not saved: ${j.error ?? 'connection lost'}. ${p.name} is back in the queue.`);
      }
      router.refresh();
    },
    [router],
  );

  // After 10 s the decision is sent; Undo before then cancels it.
  useEffect(() => {
    if (!pending) return;
    const ms = pending.sendAt - Date.now();
    const t = setTimeout(() => {
      void send(pending);
      setPending(null);
    }, Math.max(0, ms));
    return () => clearTimeout(t);
  }, [pending, send]);

  // Closing the tab inside the Undo window still sends the decision.
  useEffect(() => {
    const flush = () => {
      if (pendingRef.current) void send(pendingRef.current, true);
    };
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [send]);

  const visible = useMemo(() => rows.filter((r) => !hidden.has(r.id)), [rows, hidden]);
  const idx = detail ? visible.findIndex((r) => r.id === detail.id) : -1;
  const doneCount = CHECKS.filter((c) => checked[c.key]).length;
  const ready = doneCount === 6;
  const waiting = detail?.status === 'submitted';

  const go = useCallback((id: string | null | undefined) => id && router.push(`/verifications?tab=${tab}&id=${id}`, { scroll: false }), [router, tab]);

  const decide = useCallback(
    (decision: 'approve' | 'reject', code?: string) => {
      if (!detail || !waiting || !canDecide) return;
      if (decision === 'approve' && !ready) return;
      if (decision === 'reject' && !code) return;
      if (pendingRef.current) void send(pendingRef.current); // one at a time: flush the previous
      const name = detail.full_name || detail.profile.name || 'Applicant';
      setPending({ id: detail.id, name, decision, reason: code, note, checklist: checked, sendAt: Date.now() + 10_000 });
      setHidden((h) => new Set(h).add(detail.id));
      setToast(null);
      const next = visible.find((r) => r.id !== detail.id && !hidden.has(r.id));
      if (next) go(next.id);
      else router.push(`/verifications?tab=${tab}`, { scroll: false });
    },
    [detail, waiting, canDecide, ready, note, checked, visible, hidden, go, router, tab, send],
  );

  const undo = () => {
    if (!pending) return;
    const id = pending.id;
    setPending(null);
    setHidden((h) => {
      const n = new Set(h);
      n.delete(id);
      return n;
    });
    go(id);
  };

  // Keyboard: J/K move, A approve, R reject (1-7 pick), Z zoom, Esc.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'j') go(visible[idx + 1]?.id);
      else if (k === 'k') go(visible[idx - 1]?.id);
      else if (k === 'a') decide('approve');
      else if (k === 'r') rejectRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
      else if (k === 'z') setZoom((z) => (z ? null : images.find((i) => i.url)?.slot ?? null));
      else if (k === 'escape') setZoom(null);
      else if (/^[1-7]$/.test(k) && document.activeElement && rejectRef.current?.contains(document.activeElement)) setReason(REJECTS[Number(k) - 1].code);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, visible, idx, decide, images]);

  const name = detail ? detail.full_name || detail.profile.name || 'Applicant' : '';
  const pickOriginal = async (on: boolean) => {
    setShowOriginal(on);
    if (!on || !detail) return;
    const fresh = originals.length && originals.every((o) => o.expiresAt - Date.now() > 30_000);
    if (fresh) return;
    const r = await fetch(`/api/ops/verifications?id=${detail.id}&original=1`, { cache: 'no-store' }).catch(() => null);
    const j = r?.ok ? ((await r.json()) as { originals?: IdImage[] }) : null;
    setOriginals(j?.originals ?? []);
  };
  const croppedFront = images.find((i) => i.slot === 'front');
  const croppedBack = images.find((i) => i.slot === 'back');
  const front = showOriginal ? (originals.find((i) => i.slot === 'front_original') ?? croppedFront) : croppedFront;
  const back = showOriginal ? (originals.find((i) => i.slot === 'back_original') ?? croppedBack) : croppedBack;
  const selfies = images.filter((i) => i.slot === 'selfie' || i.slot === 'selfie2');
  const quality = (detail?.client_quality ?? {}) as Record<string, unknown>;
  const qualityPills = [
    ['Sharp', quality.sharp ?? quality.sharpness_ok],
    ['Good light', quality.light ?? quality.luma_ok],
    ['No glare', quality.no_glare ?? (quality.glare === undefined ? undefined : !quality.glare)],
    [`${quality.faces ?? 1} face on ID`, quality.faces === undefined ? undefined : quality.faces === 1],
  ].filter(([, v]) => v !== undefined) as [string, boolean][];
  const blink = selfies.length === 2 && selfies.every((s) => s.url);
  // The console's words for the one status (31 Dec 2026); Stuck is the safety check.
  const tabs = [
    { key: 'waiting', label: 'Waiting', n: counts.submitted as number | null },
    { key: 'stuck', label: 'Stuck', n: stuckCount ?? null },
    { key: 'approved', label: 'Verified', n: counts.verified as number | null },
    { key: 'rejected', label: 'Not approved', n: counts.rejected as number | null },
  ];

  const reasonMsg = REJECTS.find((r) => r.code === reason)?.message;

  return (
    <div className="flex min-h-screen flex-col">
      {/* Desktop header */}
      <header className="hidden flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-6 py-3 md:flex">
        <div className="flex flex-wrap items-center gap-3.5">
          <h1 className="m-0 text-[16px] font-semibold">Verifications</h1>
          <nav aria-label="Status" className="flex gap-1">
            {tabs.map((t) => (
              <Link
                key={t.key}
                href={`/verifications?tab=${t.key}`}
                aria-current={tab === t.key ? 'page' : undefined}
                className={`rounded-[6px] px-2.5 py-[5px] no-underline ${tab === t.key ? 'bg-text text-black' : 'text-muted hover:bg-raised hover:text-text'}`}
              >
                {t.label} {t.n == null ? null : <span className="num">{t.n}</span>}
              </Link>
            ))}
          </nav>
        </div>
        <div className="flex flex-wrap gap-3 text-[12px] text-muted">
          <span>
            <Kbd>J</Kbd> <Kbd>K</Kbd> move
          </span>
          <span>
            <Kbd>A</Kbd> approve
          </span>
          <span>
            <Kbd>R</Kbd> reject
          </span>
          <span>
            <Kbd>Z</Kbd> zoom
          </span>
        </div>
      </header>

      {/* Phone header (Mobile artboard) */}
      <header className="flex items-center justify-between border-b border-border bg-card px-4 pt-4 pb-3 md:hidden">
        <Link href={`/verifications?tab=${tab}`} aria-label="Back to queue" className="flex h-9 w-9 items-center justify-center text-text">
          <ChevronLeft size={20} strokeWidth={2} />
        </Link>
        <div className="flex flex-col items-center">
          <span className="font-semibold">Verification</span>
          <span suppressHydrationWarning className="num text-[12px] text-muted">{detail && idx >= 0 ? `${idx + 1} of ${visible.length} ${tab}` : `${visible.length} ${tab}`}</span>
        </div>
        <span suppressHydrationWarning className="num w-9 text-right text-[12px] text-muted">{detail ? age(detail.submitted_at) : ''}</span>
      </header>

      <div className="flex flex-1 flex-wrap">
        {/* Queue */}
        <section aria-label="Queue" className={`w-full border-border bg-card md:max-w-[320px] md:flex-[1_1_280px] md:border-r ${detail ? 'hidden md:block' : ''}`}>
          <div className="border-b border-raised px-4 py-2.5 text-[12px] text-muted">
            Oldest first{avgReviewSeconds ? ` · avg. review ${avgReviewSeconds < 120 ? `${avgReviewSeconds} s` : `${Math.round(avgReviewSeconds / 60)} m`}` : ''}
          </div>
          {visible.length === 0 ? <p className="px-4 py-8 text-center text-muted">{tab === 'waiting' ? 'Nothing waiting. Nice work.' : 'Nothing here.'}</p> : null}
          {visible.map((r) => {
            const on = r.id === detail?.id;
            const tone = waitTone(r.submitted_at);
            return (
              <Link
                key={r.id}
                href={`/verifications?tab=${tab}&id=${r.id}`}
                scroll={false}
                aria-current={on ? 'true' : undefined}
                className={`ops-row flex flex-col gap-1 border-b border-raised px-4 py-3 no-underline text-text ${on ? 'bg-green-soft shadow-[inset_3px_0_0_#2BB38A]' : ''}`}
              >
                <div className="flex justify-between gap-2">
                  <span className="font-semibold">{r.name || 'Applicant'}</span>
                  <span
                    suppressHydrationWarning
                    className={`num rounded-[6px] px-1.5 text-[11px] ${tone === 'red' ? 'bg-red text-black' : tone === 'amber' ? 'bg-amber-soft text-amber' : 'text-muted'}`}
                  >
                    {age(tab === 'waiting' ? r.submitted_at : r.decided_at)}
                  </span>
                </div>
                <span className="text-muted">
                  {roleLabel(r.role)} · {DOC[r.id_type] ?? r.id_type} · attempt {r.attempt}
                </span>
              </Link>
            );
          })}
        </section>

        {/* Review */}
        {detail ? (
          <section aria-label="Review" className="flex min-w-0 flex-[999_1_560px] flex-col gap-4 px-4 py-4 pb-28 md:px-6 md:py-5 md:pb-5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-border font-bold">{initials(name)}</div>
                <div className="flex flex-col">
                  <span className="text-[16px] font-semibold">{name}</span>
                  <span className="text-muted">
                    {roleLabel(detail.profile.role)}
                    <span className="hidden md:inline">
                      {detail.profile.joined ? ` · joined ${new Date(detail.profile.joined).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : ''} · {detail.listings}{' '}
                      {detail.listings === 1 ? 'listing' : 'listings'}
                      {rewardsWaiting > 0 ? ` · ${kes(rewardsWaiting)} rewards waiting` : ''}
                    </span>
                    <span className="md:hidden">
                      {' '}
                      · {DOC[detail.id_type] ?? detail.id_type} · attempt {detail.attempt}
                    </span>
                  </span>
                </div>
              </div>
              <span suppressHydrationWarning className="num hidden rounded-[6px] border border-border bg-card px-2 py-[3px] text-[12px] text-muted md:inline">
                Submitted {clock(detail.submitted_at)} · waiting {age(detail.submitted_at)}
              </span>
            </div>

            {ocr?.has_originals ? (
              <div className="flex items-center gap-1 text-[12px]" role="group" aria-label="Which ID photo">
                <button type="button" aria-pressed={!showOriginal} onClick={() => void pickOriginal(false)} className={`cursor-pointer rounded-[6px] border-0 px-2.5 py-[5px] ${!showOriginal ? 'bg-text text-black' : 'bg-transparent text-muted hover:bg-raised'}`}>
                  Cropped card
                </button>
                <button type="button" aria-pressed={showOriginal} onClick={() => void pickOriginal(true)} className={`cursor-pointer rounded-[6px] border-0 px-2.5 py-[5px] ${showOriginal ? 'bg-text text-black' : 'bg-transparent text-muted hover:bg-raised'}`}>
                  Original photo
                </button>
                <span className="text-muted">{showOriginal ? 'Each view is logged.' : 'Straightened on the phone.'}</span>
              </div>
            ) : null}

            {/* Images: big on desktop; a swipeable carousel on the phone */}
            <div className="hidden grid-cols-4 gap-3 md:grid">
              {front ? <IdFigure img={front} big now={now} zoomed={zoom === 'front'} onZoom={() => setZoom((z) => (z === 'front' ? null : 'front'))} /> : null}
              {back ? <IdFigure img={back} now={now} zoomed={zoom === 'back'} onZoom={() => setZoom((z) => (z === 'back' ? null : 'back'))} /> : null}
              <figure className="m-0 flex flex-col gap-2 rounded-[12px] border border-border bg-card p-2.5">
                <figcaption className="font-semibold">Selfie · open / blink</figcaption>
                <div className="grid grid-cols-2 gap-1.5">
                  {selfies.map((s) => (
                    <div key={s.slot} className="relative aspect-[0.8] overflow-hidden rounded-[10px] bg-[#161616]">
                      {s.url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={s.url}
                          alt={s.label}
                          className="h-full w-full cursor-zoom-in object-cover transition-transform"
                          style={{ transform: zoom === s.slot ? 'scale(2)' : undefined }}
                          onClick={() => setZoom((z) => (z === s.slot ? null : s.slot))}
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center p-2 text-center text-[12px] text-red">Not uploaded</div>
                      )}
                    </div>
                  ))}
                </div>
                <span className={`text-[12px] ${blink ? 'text-green' : 'text-amber'}`}>{blink ? '✓ Blink detected' : 'Blink not captured'}</span>
              </figure>
            </div>
            <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto md:hidden" aria-label="ID photos, swipe for more">
              {images.map((i) => (i.slot === 'front' ? (front ?? i) : i.slot === 'back' ? (back ?? i) : i)).map((img) => (
                <div key={img.slot} className="w-[88%] shrink-0 snap-center">
                  <IdFigure img={img} now={now} zoomed={zoom === img.slot} onZoom={() => setZoom((z) => (z === img.slot ? null : img.slot))} />
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {ocr ? <OcrDetails detail={detail} ocr={ocr} /> : null}
              <div className={`flex flex-col gap-2.5 rounded-[12px] border border-border bg-card p-3.5 ${ocr ? 'hidden' : ''}`}>
                <h2 className="m-0 text-[13px] font-semibold">Details: typed vs read from the ID</h2>
                <div className="num grid grid-cols-[90px_1fr_1fr_24px] items-center gap-x-2.5 gap-y-2">
                  <span className="text-muted">Name</span>
                  <span>{detail.full_name ?? '—'}</span>
                  <span className="text-muted">{detail.ocr_name ?? 'Not read'}</span>
                  <span className={detail.name_matches ? 'text-green' : 'text-red'}>{detail.name_matches ? '✓' : '✗'}</span>
                  <span className="text-muted">ID number</span>
                  <span>{detail.id_number_masked || '—'}</span>
                  <span className="text-muted">{detail.ocr_number_masked || 'Not read'}</span>
                  <span className={detail.number_matches ? 'text-green' : 'text-red'}>{detail.number_matches ? '✓' : '✗'}</span>
                  <span className="text-muted">Expiry</span>
                  <span>n/a</span>
                  <span className="text-muted">{detail.id_type === 'national_id' ? 'No expiry' : 'Check the photo'}</span>
                  <span className={detail.id_type === 'national_id' ? 'text-green' : 'text-amber'}>{detail.id_type === 'national_id' ? '✓' : '?'}</span>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[12px]">
                  {qualityPills.map(([label, ok]) => (
                    <Pill key={label} tone={ok ? 'green' : 'amber'}>
                      {label}
                    </Pill>
                  ))}
                  {detail.duplicate?.length ? (
                    <Pill tone="red">ID number used on another account ({detail.duplicate.map((d) => d.name).join(', ')})</Pill>
                  ) : (
                    <Pill tone="grey">No duplicate ID found</Pill>
                  )}
                  {detail.previous.length ? <Pill tone="grey">{detail.previous.length} earlier attempt{detail.previous.length > 1 ? 's' : ''}</Pill> : null}
                </div>
              </div>

              <fieldset className="m-0 flex flex-col gap-2 rounded-[12px] border border-border bg-card p-3.5" disabled={!waiting || !canDecide}>
                <legend className="sr-only">Checklist</legend>
                <h2 className="m-0 text-[13px] font-semibold">
                  Checklist <span className="num font-normal text-muted">· {doneCount} of 6</span>
                </h2>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
                  {CHECKS.map((c) => (
                    <label key={c.key} className="flex cursor-pointer items-center gap-2 py-[3px]">
                      <input
                        type="checkbox"
                        checked={Boolean(checked[c.key])}
                        onChange={(e) => setChecked((s) => ({ ...s, [c.key]: e.target.checked }))}
                        className="h-4 w-4 accent-[#2BB38A]"
                      />
                      <span className="hidden md:inline">{c.label}</span>
                      <span className="md:hidden">{c.short}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>

            {waiting && canDecide ? (
              <div className="hidden flex-wrap items-center gap-2.5 rounded-[12px] border border-border bg-card px-3.5 py-3 md:flex">
                <button type="button" onClick={() => decide('approve')} disabled={!ready} className="inline-flex cursor-pointer items-center gap-2 rounded-[8px] border-0 bg-green px-4 py-[9px] font-semibold text-black disabled:cursor-not-allowed disabled:bg-border disabled:text-muted">
                  {ready ? (
                    <>
                      Approve <Kbd className="!border-[#17705A] !bg-green-deep !text-black">A</Kbd>
                    </>
                  ) : (
                    'Approve · tick all 6 first'
                  )}
                </button>
                <div ref={rejectRef} role="group" aria-label="Reject reasons (1-7)" className="flex flex-wrap items-center gap-1.5">
                  <span className="text-muted">Reject:</span>
                  {REJECTS.map((r, i) => (
                    <button
                      key={r.code}
                      type="button"
                      aria-pressed={reason === r.code}
                      onClick={() => setReason(r.code)}
                      className={`cursor-pointer rounded-[8px] border px-2.5 py-[6px] ${reason === r.code ? 'border-red bg-red-soft text-red' : 'border-border bg-black text-text hover:bg-raised'}`}
                    >
                      <span className="num text-faint">{i + 1}</span> {r.label}
                    </button>
                  ))}
                </div>
                <label className="flex flex-[1_1_200px]">
                  <span className="sr-only">Optional note to the user</span>
                  <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note to the user" className="flex-1 rounded-[8px] border border-border bg-black px-2.5 py-2 text-text placeholder:text-faint" />
                </label>
                <button type="button" disabled={!reason} onClick={() => decide('reject', reason ?? undefined)} className="inline-flex cursor-pointer items-center gap-2 rounded-[8px] border border-red-line bg-card px-3.5 py-2 font-semibold text-red disabled:cursor-not-allowed disabled:opacity-50">
                  Reject <Kbd>R</Kbd>
                </button>
                <span className="w-full text-[12px] text-muted">
                  {reasonMsg ? (
                    <>
                      They’ll read: <span className="text-text">“{reasonMsg}”</span> ·{' '}
                    </>
                  ) : null}
                  Next opens automatically · Undo for 10 s
                </span>
              </div>
            ) : (
              <p className="m-0 text-muted">{waiting ? 'Your role can view but not decide.' : `Already ${detail.status}${detail.reject_reason_code ? ` · ${detail.reject_reason_code.replace(/_/g, ' ')}` : ''}.`}</p>
            )}

            {/* Phone: reasons sheet + sticky Reject / Approve */}
            {waiting && canDecide ? (
              <>
                <div className="flex flex-wrap gap-1.5 md:hidden" aria-label="Reject reason">
                  {REJECTS.map((r) => (
                    <button key={r.code} type="button" aria-pressed={reason === r.code} onClick={() => setReason(r.code)} className={`rounded-[8px] border px-2.5 py-1.5 ${reason === r.code ? 'border-red bg-red-soft text-red' : 'border-border bg-black text-text'}`}>
                      {r.label}
                    </button>
                  ))}
                </div>
                <footer className="fixed right-0 bottom-0 left-0 z-20 flex gap-2.5 border-t border-border bg-card px-4 pt-3 pb-5 md:hidden">
                  <button type="button" onClick={() => decide('reject', reason ?? undefined)} disabled={!reason} className="h-[50px] flex-1 rounded-[12px] border border-red-line bg-card font-semibold text-red disabled:opacity-50">
                    Reject
                  </button>
                  <button type="button" onClick={() => decide('approve')} disabled={!ready} className="h-[50px] flex-[2] rounded-[12px] border-0 bg-green font-semibold text-black disabled:bg-border disabled:text-muted">
                    {ready ? 'Approve' : `Approve · ${doneCount}/6`}
                  </button>
                </footer>
              </>
            ) : null}
          </section>
        ) : (
          <section className="hidden flex-[999_1_560px] items-center justify-center text-muted md:flex">{visible.length ? 'Pick a submission.' : 'Nothing waiting. Nice work.'}</section>
        )}
      </div>

      {/* Undo toast */}
      {pending || toast ? (
        <div role="status" className="fixed bottom-24 left-1/2 z-30 flex -translate-x-1/2 items-center gap-3 rounded-[10px] border border-border bg-raised px-4 py-3 md:bottom-6">
          {pending ? (
            <>
              <span>
                {pending.decision === 'approve' ? 'Approved' : 'Rejected'} {pending.name}
              </span>
              <span className="num text-faint">{Math.max(0, Math.ceil((pending.sendAt - now) / 1000))} s</span>
              <button type="button" onClick={undo} className="cursor-pointer border-0 bg-transparent p-0 font-semibold text-green-light">
                Undo
              </button>
            </>
          ) : (
            <span className="text-amber">{toast}</span>
          )}
        </div>
      ) : null}
    </div>
  );
}
