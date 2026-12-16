import { Card, MoneyRow, Pill, btn } from '@/components/ops/ui';
import { age } from '@/lib/ops/format';

/**
 * People → Spacer drawer (Spacer ratings, 16 Dec 2026): move-ins, stays hosted, rating,
 * compliments, Top Spacer, upheld disputes, reviews (with private "what went wrong"), and the
 * count correction tool (reason + audit). Data: ops_spacer_detail.
 */

export type SpacerDetail = {
  spacer: { name: string; is_top_spacer: boolean; reply_label: string | null; years_label: string | null; id_verified: boolean; kind_label: string } | null;
  stats: {
    move_ins: number;
    move_ins_auto: number;
    move_ins_adjust: number;
    move_ins_month: number;
    stays_hosted: number;
    stays_hosted_auto: number;
    stays_adjust: number;
    rating_avg: number | null;
    rating_count: number;
    cat_scores: Record<string, number>;
    compliments: Record<string, number>;
    upheld_disputes_90d: number;
    is_top_spacer: boolean;
    top_spacer_since: string | null;
    member_since: string | null;
    computed_at: string;
  } | null;
  reviews: {
    id: string;
    name: string;
    stars: number | null;
    text: string | null;
    context: string;
    status: string;
    stage: string;
    issues: string[];
    accuracy: string | null;
    deposit: string | null;
    booking_id: string;
    reply: string | null;
    reports: number;
  }[];
  corrections: { id: number; kind: string; delta: number; reason: string; actor: string; created_at: string }[];
  reports: { id: string; reason: string; detail: string | null; status: string; created_at: string }[];
  outcomes: { move_ins: number; stays_hosted: number; landlord_withdrew: number; spacer_fault: number };
};

const label = (k: string) => k.replace(/_/g, ' ');

export function SpacerPanel({
  detail,
  spacerId,
  correct,
  setFault,
}: {
  detail: SpacerDetail;
  spacerId: string;
  correct: (formData: FormData) => Promise<void>;
  setFault: (formData: FormData) => Promise<void>;
}) {
  const s = detail.stats;
  if (!s) return null;
  return (
    <>
      <Card className="num flex flex-col gap-2 p-3.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-semibold">Spacer reputation</span>
          {s.is_top_spacer ? <Pill tone="amber">👑 Top Spacer{s.top_spacer_since ? ` · ${age(s.top_spacer_since)}` : ''}</Pill> : null}
          {s.upheld_disputes_90d > 0 ? <Pill tone="red">{s.upheld_disputes_90d} upheld in 90 days</Pill> : null}
        </div>
        <MoneyRow label="Move-ins" value={`${s.move_ins}${s.move_ins_adjust ? ` (auto ${s.move_ins_auto}, corrected ${s.move_ins_adjust > 0 ? '+' : ''}${s.move_ins_adjust})` : ''} · ${s.move_ins_month} this month`} />
        <MoneyRow label="Stays hosted" value={`${s.stays_hosted}${s.stays_adjust ? ` (auto ${s.stays_hosted_auto}, corrected ${s.stays_adjust > 0 ? '+' : ''}${s.stays_adjust})` : ''}`} />
        <MoneyRow label="Rating" value={s.rating_count ? `★ ${Number(s.rating_avg ?? 0).toFixed(2)} · ${s.rating_count} reviews${s.rating_count < 3 ? ' (hidden under 3)' : ''}` : 'No reviews'} />
        <MoneyRow label="Reply time" value={detail.spacer?.reply_label ?? '—'} />
        <MoneyRow label="On E-Space" value={detail.spacer?.years_label ?? '—'} />
        <MoneyRow label="Fault codes" value={`${detail.outcomes.spacer_fault} Spacer fault · ${detail.outcomes.landlord_withdrew} landlord withdrew`} />
        {Object.keys(s.cat_scores ?? {}).length ? (
          <span className="text-muted">
            {Object.entries(s.cat_scores)
              .map(([k, v]) => `${label(k)} ${Number(v).toFixed(1)}`)
              .join(' · ')}
          </span>
        ) : null}
        {Object.keys(s.compliments ?? {}).length ? (
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(s.compliments)
              .sort((a, b) => b[1] - a[1])
              .map(([k, v]) => (
                <Pill key={k} tone="green">
                  {label(k)} · {v}
                </Pill>
              ))}
          </div>
        ) : null}
        <span className="text-[12px] text-muted">Refreshed {age(s.computed_at)} ago. Top Spacer changes only at the nightly run.</span>
      </Card>

      <Card className="flex flex-col gap-2 p-3.5">
        <span className="font-semibold">Tenant reviews ({detail.reviews.length})</span>
        {detail.reviews.length === 0 ? <span className="text-muted">None yet.</span> : null}
        {detail.reviews.slice(0, 12).map((r) => (
          <div key={r.id} className="flex flex-col gap-1 border-t border-line pt-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {r.stars ? <Pill tone={r.stars <= 2 ? 'red' : 'amber'}>{'★'.repeat(r.stars)}</Pill> : <Pill tone="grey">{r.stage}</Pill>}
              <Pill tone={r.status === 'published' ? 'green' : 'grey'}>{r.status}</Pill>
              {r.reports > 0 ? <Pill tone="red">{r.reports} report(s)</Pill> : null}
              {r.accuracy ? <Pill>as listed: {r.accuracy}</Pill> : null}
              {r.deposit ? <Pill>deposit: {r.deposit}</Pill> : null}
            </div>
            <span className="text-muted">
              {r.name} · {r.context}
            </span>
            {r.text ? <span>“{r.text}”</span> : null}
            {r.issues?.length ? <span className="text-red">Private: {r.issues.map(label).join(', ')}</span> : null}
            {r.reply ? <span className="text-muted">Reply: “{r.reply}”</span> : null}
            <a href={`/reviews?tab=spacer&open=${r.id}`} className="text-green-light no-underline hover:underline">
              Moderate →
            </a>
          </div>
        ))}
      </Card>

      {detail.reports.length ? (
        <Card className="flex flex-col gap-1.5 p-3.5">
          <span className="font-semibold">Reports about this Spacer</span>
          {detail.reports.map((x) => (
            <span key={x.id} className="text-muted">
              {label(x.reason)}
              {x.detail ? ` · “${x.detail}”` : ''} · {x.status} · {age(x.created_at)} ago
            </span>
          ))}
        </Card>
      ) : null}

      <form action={correct} className="flex flex-col gap-2">
        <span className="font-semibold">Correct a count</span>
        <span className="text-[12px] text-muted">Counts are automatic. A correction needs a reason and is written to the audit log.</span>
        <input type="hidden" name="id" value={spacerId} />
        <div className="flex gap-2">
          <select name="kind" className={btn.input} defaultValue="move_ins">
            <option value="move_ins">Move-ins</option>
            <option value="stays_hosted">Stays hosted</option>
          </select>
          <input name="delta" type="number" required placeholder="+1 or -1" className={btn.input} />
        </div>
        <input name="reason" required minLength={5} placeholder="Reason (required)" className={btn.input} />
        <button type="submit" className={btn.secondary}>
          Save correction
        </button>
      </form>
      {detail.corrections.length ? (
        <Card className="flex flex-col gap-1 p-3.5">
          <span className="font-semibold">Corrections</span>
          {detail.corrections.map((c) => (
            <span key={c.id} className="text-muted">
              {c.delta > 0 ? '+' : ''}
              {c.delta} {label(c.kind)} · {c.reason} · {c.actor} · {age(c.created_at)} ago
            </span>
          ))}
        </Card>
      ) : null}

      <form action={setFault} className="flex flex-col gap-2">
        <span className="font-semibold">Set a booking fault code</span>
        <span className="text-[12px] text-muted">Spacer fault: not a move-in, counts against Top Spacer. Landlord withdrew: never lowers an agent&rsquo;s rating or counts.</span>
        <input type="hidden" name="id" value={spacerId} />
        <input name="booking" required placeholder="Booking id" className={btn.input} />
        <select name="code" className={btn.input} defaultValue="landlord_withdrew">
          <option value="landlord_withdrew">Landlord withdrew</option>
          <option value="spacer_fault">Spacer fault</option>
          <option value="tenant_fault">Tenant fault</option>
          <option value="no_fault">No fault</option>
        </select>
        <input name="reason" required minLength={3} placeholder="Reason (required)" className={btn.input} />
        <button type="submit" className={btn.secondary}>
          Save fault code
        </button>
      </form>
    </>
  );
}
