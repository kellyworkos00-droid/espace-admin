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
