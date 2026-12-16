# espace-admin systems (what exists, and what must not break)

Written 8 Dec 2026 from the code (branch `verification-review`, section 0 of the
operations spec). The admin console is a Next.js app on Vercel. It talks to the
same Supabase database as the app, **server-side only**, with the service-role key.

**Every system below is Protected: yes.** Read this before changing code
(CLAUDE.md rule 2). The database itself (RPCs, tables, migrations) is owned and
protected by the app repo:
[e-space `docs/SYSTEMS.md`](https://github.com/kellyworkos00-droid/e-space/blob/main/docs/SYSTEMS.md).
Its section 19, "Admin console dependencies", lists every RPC and table this
console calls, so a migration there cannot drop one quietly.

`contract` blocks are read by `scripts/protected-diff-check.ts` (CI) and
`scripts/protected-contract-check.ts` (`npm run verify`). Kinds here: `export`
(file + exported name).

---

## 1. Admin sign-in and access

**Protected: yes.** Only staff get in, and every action carries who did it.

- **Files:** `src/lib/ops/auth.ts` (Supabase Auth + required TOTP, roles from admin_users), `src/lib/ops/session.ts` (cookies, 12 h idle, role pages), `src/middleware.ts`, `src/lib/auth.ts` (legacy bridge), `src/app/login/**`, `src/app/api/logout/**`, `src/app/api/phone/**` (phone PIN), `src/lib/infobip.ts`, `src/components/shell.tsx`, `src/components/nav.tsx`, `src/components/blocked-notice.tsx`.
- **Rules:**
  - Every page and server action calls `requireAdmin()`.
  - `adminActor()` names the actor passed to every `admin_*` RPC.
  - Sessions are cookie-based; logout destroys the session.
- **Tests:** `tests/characterization/admin.test.ts` (phone numbers).

```contract
export src/lib/auth.ts requireAdmin
export src/lib/auth.ts adminActor
export src/lib/auth.ts codeMatches
export src/lib/ops/auth.ts requireOps
export src/lib/ops/auth.ts getOps
export src/lib/ops/auth.ts stepUp
export src/lib/ops/session.ts canOpen
export src/lib/infobip.ts normaliseMsisdn
```

## 2. Data access (service role, server-only)

**Protected: yes.**

- **Files:** `src/lib/supabase.ts` (a thin PostgREST fetch wrapper: `sb`, `rpc`, `countRows`), `src/lib/queries.ts`.
- **Rules:**
  - The service-role key is never bundled into anything the browser loads (`server-only`, no JS client).
  - On Vercel it lives in the environment as `SUPABASE_SERVICE_ROLE_KEY`.
  - ID photos are only ever shown through short-lived signed URLs (`signedUrls`), and each view is logged (`admin_log_id_view`).

```contract
export src/lib/supabase.ts sb
export src/lib/supabase.ts rpc
export src/lib/supabase.ts hasServiceRole
export src/lib/queries.ts signedUrls
export src/lib/queries.ts getIdVerifications
export src/lib/queries.ts getPayouts
export src/lib/queries.ts getBookings
export src/lib/queries.ts getListings
```

## 3. Money, payouts and refunds

**Protected: yes.**

- **Files:** `src/app/finance/**`, `src/app/money/**`, `src/app/payouts/**`, `src/app/withdrawals/**`, `src/app/revenue/**`, `src/app/fee-rules/**`, `src/app/refunds/**`, `src/lib/fee-test-metrics.ts`.
- **RPCs:** `admin_freeze_clearing`, `admin_unfreeze_clearing`, `admin_set_payout_settings`, `admin_approve_refund_now`, `admin_hold_refund`, `admin_reject_refund`, `admin_resolve_issue`.
- **Rules:**
  - The fee model and ledger rules are the app repo's (Money and Escrow release).
  - The console never writes the ledger directly; it only calls the `admin_*` RPCs.
  - Every money action needs a reason.
  - KES everywhere. Payments go through eConfirm, never Daraja. The eConfirm 1% fee is never refunded.
- **Tests:** `tests/characterization/admin.test.ts` (off-app payment detection).

```contract
export src/lib/fee-test-metrics.ts asksForOffAppPayment
export src/lib/fee-test-metrics.ts loadTestMetrics
```

## 4. ID verification review

**Protected: yes.** Manual review. Smile ID is off.

- **Files:** `src/app/verifications/**`, `src/components/verify-review.tsx`, `src/lib/idv.ts`.
- **RPCs:** `admin_decide_id_verification`, `admin_log_id_view`.
- **Rules:**
  - The decision is approve or reject, with a reason code and the checklist. Numbers are masked (`maskNumber`).
  - SLA tones: grey under 24 h, amber 24–48 h, red over 48 h.
  - `verification_mode = 'manual'`. Never call Smile ID.
  - **ID scanner v2 (16 Dec 2026):** the review room (`src/components/ops/verification-room.tsx`) fills "Details: typed vs read from the ID" from `ops_verification_ocr` (`src/components/ops/ocr-panel.tsx`): ✓/✗ per field with confidence, the MRZ check digits, front vs back, and the `suspected_tamper` / `expired` / `needs_manual_check` flags. Read ID numbers come masked from the database. The straightened card shows by default; **Original photo** signs the scanner's original only when clicked (`signOriginals`, logged as `front_original` / `back_original` in `id_document_views`). Older submissions (no row) keep the old panel.
- **Tests:** `tests/characterization/admin.test.ts` (idv helpers).

```contract
export src/lib/idv.ts slaTone
export src/lib/idv.ts softMatch
export src/lib/idv.ts maskNumber
export src/lib/idv.ts IDV_REJECT_REASONS
export src/lib/idv.ts CHECKLIST
```

## 5. Listings, photos, reports and reviews (moderation)

**Protected: yes.**

- **Files:** `src/app/listings/**`, `src/app/photo-checks/**`, `src/app/reports/**`, `src/app/reviews/**`, `src/app/listing-funnel/**`, `src/lib/moderation.ts`, `src/lib/claude.ts` (photo scoring), `src/components/reason-select.tsx`.
- **Tables:** `listings`, `listing_reports`, `moderation_decisions`, `reviews`.
- **Rules:**
  - Every moderation decision records a reason code from `REASON_CODES` ("other" needs a note) in `moderation_decisions`.
  - The AI photo score only flags photos for a human; it never decides.
  - **Spacer reviews** (16 Dec 2026, `src/app/(ops)/reviews/spacer-reviews.tsx`): tabs "Spacer reviews: reported / all"; Keep / Hide / Remove needs a reason and goes through `ops_moderate_spacer_review` (audit-logged). People drawer shows the Spacer block (`src/components/ops/spacer-panel.tsx`, `ops_spacer_detail`) with the count correction (`ops_correct_spacer_count`, reason + audit) and booking fault codes (`ops_set_booking_fault`). These RPCs are protected in the app repo, SYSTEMS 10b.

```contract
export src/lib/moderation.ts REASON_CODES
export src/lib/moderation.ts reasonFrom
export src/lib/moderation.ts recordDecision
export src/lib/claude.ts scoreListingPhotos
```

## 6. Bookings, calendar sync, messages and support

**Protected: yes.**

- **Files:** `src/app/bookings/**`, `src/app/calendar-sync/**`, `src/app/messages/**`, `src/app/support/**`, `src/app/accounts/**`, `src/app/acquisition/**`.
- **Rules:** read-mostly views of the app's systems. Changes to booking or calendar behaviour belong in the app repo.

## 7. SMS marketing

**Protected: yes.**

- **Files:** `src/app/marketing/**`, `src/lib/sms.ts`, `src/lib/infobip.ts`.
- **Tables:** `sms_campaigns`, `sms_messages`.
- **Rules:** every marketing SMS ends with "Reply STOP to opt out." (`withOptOut`). Numbers are normalised to 2547…/2541….

```contract
export src/lib/sms.ts withOptOut
export src/lib/sms.ts OPT_OUT_LINE
export src/lib/sms.ts sendSms
```

## 8. Health and data checks

**Protected: yes.**

- **Files:** `src/app/health/**`, `src/app/data-health/**`, `src/lib/health.ts`.
- **Tables:** `data_alerts`, `calendar_conflicts`.

```contract
export src/lib/health.ts runHealthChecks
```

## 9. Guardrails (this setup)

- **Files:** `CLAUDE.md`, `docs/SYSTEMS.md`, `docs/PROTECTED_PATHS`, `.claude/settings.json`, `scripts/guard-protected.*`, `scripts/verify-on-stop.*`, `scripts/protected-*.ts`, `.github/workflows/verify.yml`, `tests/**`.
- **Rules:**
  - Characterization tests are never edited to make them pass.
  - `.claude/unlock` is empty at the end of every task.
