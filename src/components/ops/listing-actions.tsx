'use client';

import { useState } from 'react';

import { btn } from './ui';

/** Request changes & hide · Fix area & approve · Pause · Remove (fake, with a confirm). Every action needs a reason. */
export function ListingActions({ id, owner, fromPin, message, act }: { id: string; owner: string; fromPin: string | null; message: string; act: (f: FormData) => Promise<void> }) {
  const [msg, setMsg] = useState(message);
  const [reason, setReason] = useState('');
  const [confirmRemove, setConfirmRemove] = useState(false);
  return (
    <form action={act} className="flex flex-col gap-2.5 rounded-[12px] border border-border bg-card p-3.5">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="owner" value={owner} />
      <input type="hidden" name="area" value={fromPin ?? ''} />
      <h2 className="m-0 text-[13px] font-semibold">Message to the Spacer (request changes)</h2>
      <label className="flex">
        <span className="sr-only">Message</span>
        <textarea name="message" value={msg} onChange={(e) => setMsg(e.target.value)} className="min-h-16 flex-1 rounded-[8px] border border-border bg-black p-2.5 leading-normal text-text" />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-muted">Reason (goes to the audit log)</span>
        <input name="reason" required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. pin and photos are in Ruiru" className={btn.input} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" name="kind" value="request" className={btn.primary} disabled={!reason}>
          Request changes &amp; hide
        </button>
        {fromPin ? (
          <button type="submit" name="kind" value="fix" className={btn.secondary} disabled={!reason}>
            Fix area to {fromPin} &amp; approve
          </button>
        ) : null}
        <button type="submit" name="kind" value="pause" className={btn.secondary} disabled={!reason}>
          Pause
        </button>
        {confirmRemove ? (
          <button type="submit" name="kind" value="remove" className={btn.danger} disabled={!reason}>
            Confirm: remove as fake
          </button>
        ) : (
          <button type="button" onClick={() => setConfirmRemove(true)} className={btn.danger} disabled={!reason}>
            Remove (fake)
          </button>
        )}
      </div>
    </form>
  );
}
