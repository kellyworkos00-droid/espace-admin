import { REASON_CODES } from '@/lib/moderation';

/** The required "why" on every moderation action. "Other" needs a note. */
export function ReasonSelect({ compact }: { compact?: boolean }) {
  return (
    <>
      <select name="reasonCode" defaultValue="" required aria-label="Reason" style={{ maxWidth: compact ? 150 : 220 }}>
        <option value="" disabled>
          Why?
        </option>
        {REASON_CODES.map((reason) => (
          <option key={reason.value} value={reason.value}>
            {reason.label}
          </option>
        ))}
      </select>
      <input type="text" name="reasonNote" placeholder="Note" aria-label="Note" style={{ maxWidth: compact ? 110 : 180 }} />
    </>
  );
}
