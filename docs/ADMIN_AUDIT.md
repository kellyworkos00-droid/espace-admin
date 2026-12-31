# Admin panel audit (31 Dec 2026) — BEFORE

How this was checked:
- **Data:** every page's own reads, called exactly as the page calls them (service role, REST), read-only, against production. Nothing was written. Counts are from those calls.
- **UI and taps:** code review of every page and shared component. **Not rendered in a browser**: this machine had 369 MB of free RAM, no Playwright or browser installed, and the local preview mode (`OPS_LOCAL_PREVIEW`) still writes to the live database from its buttons. See "What could not be checked".

Status: ✅ works · ⚠️ partly · ❌ broken · 🗑 orphan or duplicate.

## A. Problems on every page (shared parts)

| # | Where | Status | What's wrong | Fix |
|---|---|---|---|---|
| G1 | `btn.*` in `ui.tsx` (all buttons) | ❌ phone | 13 px text + 9 px padding ≈ 34–36 px tall; below 44 px | min-h 44 px on phones (`max-md:min-h-11`), keep desktop size |
| G2 | `btn.input`, native inputs | ❌ phone | 13 px text: iPhone zooms in on every field | 16 px on phones; right keyboard (`inputMode`) for amounts and phones |
| G3 | **Every server-action form** (payouts, issues, settings, stages, support, people, reviews, listings, notifications) | ❌ | No pending state: the button stays live while the action runs, so a double tap submits twice (money and verification included) | One `<SubmitButton>` (`useFormStatus`): disabled + spinner while pending |
| G4 | `data-table.tsx` (People, Bookings, Listings, Reviews, Audit, Support) | ⚠️ phone | 760 px wide table scrolls sideways inside a card; no sticky first column, no card view | Phone: each row becomes a card (key fields), tap opens the drawer |
| G5 | `drawer.tsx` | ⚠️ phone | Close button 32 px; no swipe-down; side panel on a phone | 44 px close; bottom sheet on phones with swipe-down; tap outside already works (Radix) |
| G6 | No `error.tsx` / `loading.tsx` anywhere | ❌ | A server error shows Next's error page; a slow page shows nothing until it's ready | `(ops)/error.tsx` (friendly message + Try again, logs route only), `(ops)/loading.tsx` skeleton |
| G7 | Phone nav (`sidebar.tsx`) | ⚠️ | Hamburger and search buttons are 36 px; the menu covers the page and closes on navigate (✅) | 44 px buttons; current page highlighted (✅ already) |
| G8 | Brand in the shell | ❌ rule | A drawn green "e" tile, not the real logo (`public/brand/*.png` exist, white on transparent) | Use `public/brand/wordmark.png` / `mark.png` |
| G9 | Theme | ⚠️ decision | The console is **dark only** by design (Dec redesign, `ops.css`). The spec asks for white or off-white | **Your call**: keep dark and polish it, or switch to light |
| G10 | Session expiry | ✅ / ⚠️ | Pages redirect to `/login?next=…` ✅; a server action after expiry throws "Your session ended" into the error page | Caught by G6's error page with a "Sign in again" link |
| G11 | Feedback after actions | ⚠️ | Success and errors appear as a `?done=` / `?error=` banner at the top, not a toast; fine on desktop, easy to miss on a phone | Keep the banner, but make it sticky near the top |

## B. Pages and tabs

| Page / tab | Route | Shows / does | Data source | Probe (real data) | Status | What's wrong | Fix |
|---|---|---|---|---|---|---|---|
| Command centre | `/` | What needs me now, KPIs, activity | `ops_today`, `ops_activity_feed`, `healthSummary` | 200; 12 activity rows | ⚠️ | No card for **Stuck** verifications or open support tickets; G1–G6 | Add the two cards, each opening its tab |
| Nav counts | sidebar | badges | `ops_counts` | 200 | ✅ | — | — |
| Verifications › Waiting | `/verifications?tab=waiting` | review room, approve / reject | `ops_verification_queue('submitted')` | 200, 0 waiting | ✅ data | G1, G3 n/a (client room has its own pending) | — |
| Verifications › Stuck | `?tab=stuck` | safety check | `idv_stuck` | **404: function missing** | ❌ | The migration `202612311000` isn't applied, so the tab says the check couldn't run | Apply the migration (needs your yes) |
| Verifications › Verified | `?tab=approved` | history | queue `verified` | 200, 1 | ✅ | — | — |
| Verifications › Not approved | `?tab=rejected` | history | queue `rejected` | 200, 1 | ✅ | — | — |
| Listings review › All / Location / Photo / Duplicate / Reported | `/listings-review?tab=…` | flags | `ops_listing_flags` | 200: 7 / 1 / 0 / 0 / 6 | ✅ data | G1, G3 | — |
| Issues & refunds › Window / Hold / Issues / Refunded | `/issues?tab=…` | refunds | `ops_issue_list` | 200: 0 / 0 / 0 / 0 | ✅ data | Empty states exist; G3 on refund actions (**money**) | G3 |
| Support › Open / Resolved / Privacy | `/support?tab=…` | tickets, replies | `support_tickets`, messages, deletion requests | 200: 1 / 0 / 0 | ✅ data | G3 (reply, status), G4 | G3, G4 |
| Finance | `/finance` | revenue, ledger, rewards | `ops_finance`, `ops_ledger`, `ops_rewards_report` | 200; ledger 0 rows | ✅ data | Ledger empty although 6 bookings are held: data, not a page bug (noted) | — |
| Payouts › Needs action / Processing / Paid / Failed | `/payouts?tab=…` | approve payouts | `ops_payout_queue` | 200: 0 / 0 / 3 / 0 | ✅ data | G3 on approve / notify (**money**) | G3 |
| Withdraw revenue | `/withdraw` | withdraw platform money | `ops_withdraw_available` + `withdraw-flow` | 200 | ✅ data | Client flow has its own pending | — |
| Bookings › All / Escrow / Released / Refunded / Requests | `/bookings?tab=…` | bookings | `bookings` | 200: 33 / 6 / 0 / 0 / 0 | ✅ data | G4 | G4 |
| Listings | `/listings` | listings, drawer | `listings` | 200: 84 | ✅ data | G3, G4 | G3, G4 |
| People › Everyone | `/people` | people, drawer | `profiles` | 200: 51 | ✅ | G4 | G4 |
| People › Spacers | `?tab=spacers` | Spacers | `profiles` (`spacer_kind` or `role=lister`) | **3**, but **5** people have listings | ❌ | Misses Spacers whose role is still "renter" (the app has no modes: anyone with a listing is a Spacer) | Filter on "has a listing" |
| People › Spacers, ID not verified | `?tab=unverified` | who to chase | `spacer_kind not null & not approved` | **0**, really **4** | ❌ | Same cause: nobody has `spacer_kind` set | Same fix |
| People › Internal | `?tab=internal` | staff | `is_internal` | 11 | ✅ | — | — |
| People drawer | `?open=<id>` | person, wallet, ID, counts | `get_wallet_summary`, `ops_spacer_detail`, `id_verifications` | wallet 200 | ✅ data | G3, G5 | G3, G5 |
| Reviews › Published / Waiting / Low / Removed | `/reviews?tab=…` | moderation | `reviews` | 26 / 0 / 0 / 0 | ✅ data | G3, G4 | — |
| Matatu stages | `/stages` | add / edit / deactivate | `matatu_stages` | 0 rows | ✅ | Not in the support role's pages (owner only) | Fine as is |
| Growth | `/growth` | funnel | `ops_today`, `listings`, `profiles` | 200 | ✅ data | Funnel empty while `analytics_enabled` is off (correct) | — |
| System health | `/health` | checks | `healthSummary` | 200 | ✅ | Stuck checks pass silently until the migration is applied | — |
| Notifications › Delivery / Lookup / Homes / Templates | `/notifications?tab=…` | push v2 | `ops_push_v2_overview`, `ops_push_v2_user`, `homes_near_you_run` (dry run), `notification_templates` | 200 | ✅ data | G3 (template edit, test push) | G3 |
| Settings › Team / Payout accounts / Payout settings / Fees / Flags / Legal | `/settings?tab=…` | owner settings (2FA code) | `admin_users`, `ops_payout_accounts`, `payout_settings`, `ops_fee_rules_v2`, `app_config`, `legal_documents` | 200: 1 / 0 / 3 / 9 / 18 / 1 | ✅ data | G2 (code and amount inputs), G3 (**money**) | G2, G3 |
| Audit log | `/audit` | every admin action | `admin_audit_log` | 15 | ✅ | G4 | G4 |
| Search (palette) | ⌘K / phone search | people, bookings, listings | `ops_search` | 200 | ✅ | — | — |
| Login / 2FA | `/login`, `/login/2fa` | sign in, TOTP | Supabase Auth | — | ✅ (code) | G2 (code input should be 16 px, `inputMode=numeric`) | G2 |
| Forbidden | `/forbidden` | role can't open | — | — | ✅ | — | — |
| Withdraw receipt | `/withdraw/receipt/[id]` | printable receipt | `getOps` | — | ✅ (code) | — | — |
| Proof fixtures | `/proof/[name]` | screenshots with fixed data | none | 404 outside local preview (by design) | ✅ | — | — |

## C. Old pages outside `(ops)` (not in the nav)

| Page | Route | Data | Probe | Status | Recommendation |
|---|---|---|---|---|---|
| Acquisition | `/acquisition` | `acquisition_codes`, `host_funnel_events` | 30 codes, 142 events | 🗑 orphan | **Keep, and link it from Growth.** No `(ops)` page shows referral codes or the host funnel |
| Calendar sync | `/calendar-sync` | `calendar_feeds`, runs, conflicts | 0 / 0 / 0 | 🗑 orphan | **Keep, but move into `(ops)`** later: the only view of imported calendars; empty today |
| Fee rules | `/fee-rules` | `fee_rules` (old engine), `checkouts` | 13 / 8 | 🗑 duplicate | **Retire later**: Settings › Fees (`ops_fee_rules_v2`) replaces it; keep until fee engine part C is live |
| Marketing (SMS) | `/marketing` | `sms_campaigns`, `sms_messages` | 0 / 0 | 🗑 orphan | **Keep hidden**: never used; protected (SMS marketing) |
| Messages | `/messages` | `messages` (97) | 97 rows | 🗑 orphan | **Decide**: the only place to read chats (safety checks); either link it from People or retire it. It shows private messages, so it should stay owner-only |
| Photo checks | `/photo-checks` | photo flag tables | 0 / 0 | 🗑 duplicate | **Retire later**: Listings review › Photo / Duplicate replaces it |

## D. API routes

| Route | Guard | Status | Note |
|---|---|---|---|
| `api/ops/activity`, `counts`, `search`, `token`, `ledger.csv` | `getOps` | ✅ | — |
| `api/ops/verifications`, `api/ops/withdraw` | `opsFor` + role | ✅ | money / verification: unchanged |
| `api/ops/push` | session (POST), `CRON_SECRET` (GET) | ✅ | — |
| `api/webhooks/payouts` | signature check | ✅ | — |
| `revenue/export`, `revenue/test-metrics` | admin guard | ✅ | — |
| `api/logout` | none needed | ✅ | — |
| `api/phone/send`, `api/phone/verify` | **none** (by design) | ⚠️ note | Used by the app's phone check; takes only a number; bounded by Infobip limits (3 a day per number, 100 a day). Not changed (security stays the same) |

## E. What could not be checked here

- **Rendering at 390 px and 1440 px, console errors, the tap-blocking test, screenshots and the recording.** They need a browser and about 1.5 GB of free memory (Next server + Chromium); this machine had 369 MB free, and Playwright isn't installed.
- **Action tests** (approve or reject a test ID, approve a test withdrawal, resolve a test ticket) need a **test database**. There is only production, and the local preview mode writes to it.

## Summary (before)

- Data: 31 page/tab reads ✅, **3 ❌** (Stuck: migration not applied; People › Spacers and › Spacers, ID not verified: wrong filter).
- Phone and taps: **every page ❌** on G1 (tap size), G2 (input zoom) and G3 (no pending state, double submits), plus G6 (no error or loading pages).
- Old pages: 6 orphans or duplicates (recommendations above; nothing deleted).
- Security: unchanged; every page and action is guarded.
