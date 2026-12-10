# E-Space: rules for every task (read before touching code)

1. EXTEND, DON'T REPLACE. New features are added next to what exists. Never delete, rename or
   rewrite a function, RPC, table, column, component or algorithm unless the task names it
   explicitly and says "replace".
2. BEFORE EDITING: read docs/SYSTEMS.md. List every protected system the task touches. If the
   task doesn't name it, don't change its behaviour; build around it.
3. PROTECTED FILES (docs/PROTECTED_PATHS) are locked by a hook. To edit one, the task must name
   that system; add the path to .claude/unlock with a one-line reason, then remove it after.
4. DATABASE: migrations are append-only. Never edit an old migration. Changing an RPC's
   behaviour or signature = a new versioned RPC (get_home_feed_v2); keep the old one until no
   released app version calls it. No DROP in the same PR as a feature.
5. NEW BEHAVIOUR GOES BEHIND A FLAG (feature_flags table / remote config) so the old path still works.
6. TESTS FIRST: if you touch a protected system, its characterization tests must still pass
   unchanged. Never edit a characterization test to make it pass. If the behaviour is meant to
   change, say so in the PR and get Zach's OK.
7. EVERY TASK ENDS WITH `npm run verify` GREEN and a "Preserved" checklist in the proof:
   each protected system, untouched or changed-on-purpose, plus test results.
8. COMMIT AND PUSH TO main, always (Zach, 10 Dec 2026): no feature branches. Tag before you start
   (git tag pre-<task> and push the tag) so any task can be undone. Never force-push, never rewrite history.
9. Standing facts: payments use the eConfirm escrow API (not Daraja); KES everywhere; "E-Space"
   with the hyphen; Google Maps only; no Saved/Favourites; analytics_enabled stays OFF in prod;
   Smile ID off, verification manual; official third-party logos only.

### How these rules are wired in this repo (espace-admin)
- The database (RPCs, tables, migrations) is owned by the e-space app repo; its
  docs/SYSTEMS.md section 19 protects every RPC and table this console calls. A
  database change for the console is a new migration in the app repo.
- Remote config / flags = the `app_config` table.
- Tests: `npm run verify` = typecheck + node:test characterization tests
  (`tests/`) + the docs/SYSTEMS.md contract check. There is no ESLint set up here
  yet (`next lint` would ask to install it), so lint is not part of verify.
- `.claude/unlock` format: `<path or glob>  # <task>: <why>`. Git-ignored; empty at the end of a task.
- PR body lines CI reads: `Protected change: <System> — <why>`, `Protected removal: <name> — <why>`.
- Undo: revert the PR; on Vercel, Deployments > last good one > Promote to Production
  (see the app repo's docs/ROLLBACK.md).

---

# E-Space: rules for Claude Code

## Repos
- App (React Native + Expo): https://github.com/kellyworkos00-droid/e-space.git
- Admin panel (Next.js on Vercel): https://github.com/kellyworkos00-droid/espace-admin.git

## Git: always commit
- After every completed task (and after each logical step of a big task),
  run the checks (typecheck, lint, tests), then `git add`, commit with a clear
  message ("fix(wallet): reconcile stuck withdrawals"), and push.
- Never leave work uncommitted at the end of a session. If checks fail,
  commit to a branch named wip/<topic> and tell me.
- Never commit secrets: .env files, Supabase service role key, eConfirm keys,
  Google keys, keystores. Keep them in .gitignore and in EAS/Vercel env vars.
- Never force-push to main. Never rewrite history.
- At the end of every task, tell me the commit hash(es) and the build or
  deploy number/channel where I can test.

## Product rules
- Payments use the escrow API provider eConfirm, NEVER Safaricom Daraja.
- Currency is "KES" everywhere. The brand is written "E-Space" (with hyphen).
- Navigation only happens on user taps, never from state changes or effects.
- Google Maps only (PROVIDER_GOOGLE), no OpenStreetMap.
- No Saved/Favourites feature: no heart icons.
- Spacers = hosts/landlords/agents. One account; Spacer tools appear
  automatically; no mode switch.
- analytics_enabled stays OFF in production until Zach says.
- ID verification is manual (verification_mode = 'manual'); never call
  Smile ID while it's off.
- Design: cream #F5F2EA, deep green #0F6A59, ink #12232A; 3D icons for big
  moments, line icons for utility UI; official third-party logos only.

## Specs
- All specs live in docs/specs/. Read the relevant spec before changing a
  feature. The money source of truth is
  docs/specs/espace-payments-commission-wallet-master.md.
- Always finish with: "Implement everything and show me the proof."
  (Don't stop after a diagnosis; implement, deploy, show proof.)
