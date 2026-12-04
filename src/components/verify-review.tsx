'use client';

import { useEffect, useRef, useState } from 'react';

import { CHECKLIST, IDV_REJECT_REASONS, softMatch } from '@/lib/idv';

type Slot = { key: string; label: string; url: string | null };

/**
 * The interactive review: zoomable photos, OCR-vs-typed match, capture quality,
 * the six-item checklist that gates Approve, and the reject reasons with the
 * exact message the applicant will read. Keyboard: A approve, R reject,
 * J / K next / previous, Z zoom the ID front.
 */
export function VerifyReview({
  verificationId,
  typedName,
  typedNumber,
  ocrName,
  ocrNumber,
  quality,
  slots,
  duplicate,
  nextHref,
  prevHref,
  decide,
}: {
  verificationId: string;
  typedName: string | null;
  typedNumber: string | null;
  ocrName: string | null;
  ocrNumber: string | null;
  quality: Record<string, unknown> | null;
  slots: Slot[];
  duplicate: boolean;
  nextHref: string | null;
  prevHref: string | null;
  decide: (formData: FormData) => void;
}) {
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const [zoom, setZoom] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState<string>('');
  const approveRef = useRef<HTMLButtonElement>(null);
  const complete = CHECKLIST.every((c) => ticked[c.key]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
      if (e.key === 'a' && complete) approveRef.current?.click();
      else if (e.key === 'r') setRejecting(true);
      else if (e.key === 'z') setZoom(slots.find((s) => s.key === 'front')?.url ?? null);
      else if (e.key === 'j' && nextHref) window.location.href = nextHref;
      else if (e.key === 'k' && prevHref) window.location.href = prevHref;
      else if (e.key === 'Escape') { setZoom(null); setRejecting(false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [complete, nextHref, prevHref, slots]);

  const nameMatch = softMatch(ocrName, typedName);
  const numberMatch = softMatch(ocrNumber, typedNumber);
  const q = quality ?? {};
  const qualityBits = [
    ['sharp', q.sharpness != null ? `sharp ${q.sharpness}` : null],
    ['light', q.luma != null ? `light ${q.luma}` : null],
    ['glare', q.glare != null ? `glare ${q.glare}` : null],
    ['faces on ID', q.faces != null ? `${q.faces}` : null],
  ].filter(([, v]) => v) as [string, string][];

  return (
    <div className="idv-review">
      <div className="idv-photos">
        {slots.map((s) => (
          <figure key={s.key} className="idv-photo">
            {s.url ? (
              <button type="button" className="idv-photo-btn" onClick={() => setZoom(s.url)} aria-label={`Zoom ${s.label}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={s.url} alt={s.label} />
              </button>
            ) : (
              <div className="idv-photo-missing">Not uploaded. Ask the user to retake.</div>
            )}
            <figcaption>{s.label}</figcaption>
          </figure>
        ))}
      </div>

      <div className="idv-facts">
        <div className="idv-fact">
          <span>Typed name</span>
          <strong>{typedName || '—'}</strong>
          <em className={ocrName ? (nameMatch ? 'ok' : 'warn') : ''}>{ocrName ? `OCR ${ocrName} ${nameMatch ? '✓' : '⚠'}` : 'no OCR'}</em>
        </div>
        <div className="idv-fact">
          <span>Typed number</span>
          <strong>{typedNumber || '—'}</strong>
          <em className={ocrNumber ? (numberMatch ? 'ok' : 'warn') : ''}>{ocrNumber ? `OCR ${ocrNumber} ${numberMatch ? '✓' : '⚠'}` : 'no OCR'}</em>
        </div>
        {qualityBits.length ? (
          <div className="idv-fact">
            <span>Capture quality</span>
            <strong>{qualityBits.map(([, v]) => v).join(' · ')}</strong>
          </div>
        ) : null}
        {duplicate ? <div className="idv-flag">⚠ This ID number is on another account</div> : <div className="idv-noflag">No flags</div>}
      </div>

      <fieldset className="idv-checklist">
        {CHECKLIST.map((c) => (
          <label key={c.key}>
            <input type="checkbox" checked={Boolean(ticked[c.key])} onChange={(e) => setTicked((t) => ({ ...t, [c.key]: e.target.checked }))} />
            {c.label}
          </label>
        ))}
      </fieldset>

      {!rejecting ? (
        <div className="idv-actions">
          <form action={decide}>
            <input type="hidden" name="id" value={verificationId} />
            <input type="hidden" name="decision" value="approve" />
            <input type="hidden" name="checklist" value={JSON.stringify(ticked)} />
            <button ref={approveRef} type="submit" className="idv-approve" disabled={!complete} title={complete ? 'Approve (A)' : 'Tick every box first'}>
              Approve <kbd>A</kbd>
            </button>
          </form>
          <button type="button" className="idv-reject-open" onClick={() => setRejecting(true)}>
            Reject <kbd>R</kbd>
          </button>
        </div>
      ) : (
        <form action={decide} className="idv-reject-form">
          <input type="hidden" name="id" value={verificationId} />
          <input type="hidden" name="decision" value="reject" />
          <label className="idv-field">
            Reason
            <select name="reason" value={reason} onChange={(e) => setReason(e.target.value)} required>
              <option value="">Pick a reason…</option>
              {IDV_REJECT_REASONS.map((r) => (
                <option key={r.value} value={r.value}>{r.label}</option>
              ))}
            </select>
          </label>
          {reason ? <p className="idv-reason-preview">They’ll read: “{IDV_REJECT_REASONS.find((r) => r.value === reason)?.message}”</p> : null}
          <label className="idv-field">
            Note (optional)
            <input type="text" name="note" placeholder="Anything else for the applicant" />
          </label>
          <div className="idv-actions">
            <button type="submit" className="idv-reject" disabled={!reason}>Send rejection</button>
            <button type="button" className="idv-cancel" onClick={() => setRejecting(false)}>Cancel</button>
          </div>
        </form>
      )}

      {zoom ? (
        <div className="idv-lightbox" role="dialog" aria-label="Zoomed photo" onClick={() => setZoom(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={zoom} alt="Zoomed" />
          <button type="button" className="idv-lightbox-close" onClick={() => setZoom(null)}>Close ✕</button>
        </div>
      ) : null}
    </div>
  );
}
