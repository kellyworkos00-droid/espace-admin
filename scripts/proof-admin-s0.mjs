// node scripts/proof-admin-s0.mjs
// Proof for admin spec §0 (prints no secrets, no signed URLs):
//  1. The verification queue reads id_verifications, and the waiting
//     submission's photos open through 5-minute SERVER signed URLs.
//  2. The KES 300 alert is closed: reconciled with a reason and audited, and
//     the "payouts above what escrow released" rule now finds nothing.
//  3. The updated verification health checks.
import fs from 'node:fs';
import { createRequire } from 'node:module';

// pg lives in the app project; the console itself never talks to Postgres directly.
const pg = createRequire('D:/e-space/e-space/package.json')('pg');
const env = Object.fromEntries(fs.readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
const BASE = env.SUPABASE_URL;
const KEY = env.SUPABASE_SERVICE_ROLE_KEY;
const db = new pg.Client({ connectionString: env.SUPABASE_DB_URL.replace(':5432/', ':6543/'), ssl: { rejectUnauthorized: false } });
await db.connect();
const q = async (sql, p) => (await db.query(sql, p)).rows;
let fails = 0;
const ok = (label, pass, extra = '') => { if (!pass) fails++; console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${extra ? `  (${extra})` : ''}`); };

/* 1 ---------------------------------------------------------------- photos */
const waiting = await q(`select v.id, v.bucket, v.id_type, v.front_path, v.back_path, v.selfie_path, v.selfie_path_2, v.submitted_at, p.full_name
  from id_verifications v left join profiles p on p.id = v.user_id where v.status = 'submitted' order by v.submitted_at`);
console.log(`Queue: ${waiting.length} waiting`);
for (const w of waiting) {
  const hours = (Date.now() - new Date(w.submitted_at).getTime()) / 3.6e6;
  console.log(`  ${w.full_name ?? 'Applicant'} · ${w.id_type} · waiting ${hours >= 48 ? Math.round(hours / 24) + ' d (RED, over 48 h)' : Math.round(hours) + ' h'} · bucket ${w.bucket}`);
  const paths = [['ID front', w.front_path], ['ID back', w.back_path], ['Selfie', w.selfie_path], ['Selfie 2', w.selfie_path_2]];
  const present = paths.filter(([, p]) => p).map(([, p]) => p);
  const signed = await fetch(`${BASE}/storage/v1/object/sign/${w.bucket}`, {
    method: 'POST', headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ expiresIn: 300, paths: present }),
  }).then((r) => r.json());
  for (const [label, path] of paths) {
    if (!path) { console.log(`    ${label.padEnd(9)} not uploaded -> the page says "Not uploaded. Ask the user to retake."`); continue; }
    const row = signed.find((s) => s.path === path);
    if (!row?.signedURL) { ok(`${label}: signed URL created`, false, row?.error ?? 'no url'); continue; }
    const img = await fetch(`${BASE}/storage/v1${row.signedURL}`);
    const bytes = (await img.arrayBuffer()).byteLength;
    ok(`${label.padEnd(9)} opens through a 5-minute server signed URL`, img.status === 200 && /image/.test(img.headers.get('content-type') ?? ''), `HTTP ${img.status}, ${img.headers.get('content-type')}, ${Math.round(bytes / 1024)} KB`);
  }
  const anon = await fetch(`${BASE}/storage/v1/object/${w.bucket}/${present[0]}`, { headers: { apikey: env.SUPABASE_ANON_KEY ?? '', Authorization: `Bearer ${env.SUPABASE_ANON_KEY ?? ''}` } });
  ok('  ...and the same photo is refused to the public key', anon.status >= 400, `HTTP ${anon.status}`);
}

/* 2 ---------------------------------------------------------------- KES 300 */
const rec = await q(`select amount_kes, reconciled_reason from payout_requests where reconciled_at is not null`);
ok('the 3 owner test withdrawals (KES 300) are reconciled, each with a written reason', rec.length === 3 && rec.reduce((t, r) => t + r.amount_kes, 0) === 300 && rec.every((r) => r.reconciled_reason?.length > 40));
console.log(`  reason: "${rec[0]?.reconciled_reason}"`);
const audit = await q(`select count(*)::int n from admin_audit_log where action = 'payout_reconciled'`);
ok('each one is in the audit log', audit[0].n === 3);
// The health rule as now written: paid/queued payouts, excluding internal accounts and reconciled rows, vs released.
const over = await q(`
  with claimed as (
    select pr.profile_id, sum(pr.amount_kes) kes from payout_requests pr join profiles p on p.id = pr.profile_id
     where pr.status not in ('cancelled','failed') and pr.reconciled_at is null and not coalesce(p.is_internal, false)
     group by pr.profile_id),
  released as (
    select b.host_profile_id profile_id, sum(coalesce(b.host_payout_amount, b.amount_kes)) kes from bookings b
     where b.payment_status = 'released' group by b.host_profile_id)
  select c.profile_id from claimed c left join released r on r.profile_id = c.profile_id where c.kes > coalesce(r.kes, 0)`);
ok('"Payouts above what escrow released" now finds nothing (the critical alert clears)', over.length === 0, `${over.length} account(s)`);

/* 3 ---------------------------------------------------------------- new verification checks */
const unverifiedWithdrawals = await q(`
  select pr.id from payout_requests pr join profiles p on p.id = pr.profile_id
   where pr.status not in ('cancelled','failed','paid') and not coalesce(p.is_internal, false)
     and coalesce(p.id_status, 'not_submitted') <> 'verified' and not coalesce(p.verified, false)`);
console.log(`NEW critical: "Withdrawal requested by an unverified account" -> ${unverifiedWithdrawals.length} today`);
const aged = await q(`
  select distinct l.owner_profile_id from listings l join profiles p on p.id = l.owner_profile_id
   where l.created_at < now() - interval '30 days' and not coalesce(p.is_internal, false)
     and coalesce(p.id_status, 'not_submitted') <> 'verified' and not coalesce(p.verified, false)`);
console.log(`NEW informational: "Listings live from unverified Spacers for over 30 days" -> ${aged.length} Spacer(s)`);
console.log('REMOVED: "Unverified accounts with live homes" (listing no longer needs verification)');

await db.end();
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exitCode = fails ? 1 : 0;
