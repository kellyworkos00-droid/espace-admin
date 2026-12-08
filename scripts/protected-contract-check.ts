/**
 * Keeps docs/SYSTEMS.md honest: every item in a `contract` block must exist.
 *   - export / edge: checked against the files (always);
 *   - rpc / table / view / column / trigger / cron: checked against the live
 *     database (read-only catalog queries) when SUPABASE_DB_URL is available.
 *
 *   node scripts/protected-contract-check.ts [--skip-if-no-db]
 * Part of `npm run verify`. In espace-admin there is no pg driver, so only the
 * files half runs here; the admin's database dependencies are protected in the
 * app repo's docs/SYSTEMS.md ("Admin console dependencies"), where migrations live.
 */

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { parseContract } from './protected-lib.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const items = parseContract(fs.readFileSync(path.join(ROOT, 'docs', 'SYSTEMS.md'), 'utf8'));
const missing: string[] = [];

const exported = (text: string, name: string) =>
  new RegExp(`export\\s+(?:default\\s+)?(?:async\\s+)?(?:function\\*?|const|let|var|class|type|interface|enum)\\s+${name}\\b`).test(text) ||
  new RegExp(`export\\s*\\{[^}]*\\b${name}\\b[^}]*\\}`).test(text);

for (const item of items) {
  if (item.kind === 'export' && item.file) {
    const file = path.join(ROOT, item.file);
    if (!fs.existsSync(file) || !exported(fs.readFileSync(file, 'utf8'), item.name)) missing.push(`export ${item.file} ${item.name} (${item.system})`);
  } else if (item.kind === 'edge') {
    if (!fs.existsSync(path.join(ROOT, 'supabase', 'functions', item.name, 'index.ts'))) missing.push(`edge ${item.name} (${item.system})`);
  }
}

function databaseUrl() {
  if (process.env.SUPABASE_DB_URL) return process.env.SUPABASE_DB_URL;
  const file = path.resolve(ROOT, '..', 'espace-admin', '.env.local');
  if (!fs.existsSync(file)) return null;
  const line = fs.readFileSync(file, 'utf8').split(/\r?\n/).find((l) => l.startsWith('SUPABASE_DB_URL='));
  return line ? line.slice('SUPABASE_DB_URL='.length).trim() : null;
}

const url = databaseUrl();
const sqlKinds = items.filter((i) => ['rpc', 'table', 'view', 'column', 'trigger', 'cron'].includes(i.kind));
let checkedDb = 0;
let pg: any = null;
try {
  pg = createRequire(import.meta.url)('pg');
} catch {
  pg = null;
}
if (url && pg) {
  const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    const one = async (sql: string, params: unknown[]) => (await client.query(sql, params)).rowCount > 0;
    for (const item of sqlKinds) {
      const [t, c] = item.name.split('.');
      const ok =
        item.kind === 'rpc'
          ? await one(`select 1 from pg_proc where proname = $1 and pronamespace = 'public'::regnamespace`, [item.name])
          : item.kind === 'table'
            ? await one(`select 1 from pg_class where relname = $1 and relkind in ('r','p') and relnamespace = 'public'::regnamespace`, [item.name])
            : item.kind === 'view'
              ? await one(`select 1 from pg_class where relname = $1 and relkind in ('v','m') and relnamespace = 'public'::regnamespace`, [item.name])
              : item.kind === 'column'
                ? await one(`select 1 from information_schema.columns where table_schema = 'public' and table_name = $1 and column_name = $2`, [t, c])
                : item.kind === 'trigger'
                  ? await one(`select 1 from pg_trigger where tgname = $1 and not tgisinternal`, [item.name])
                  : await one(`select 1 from cron.job where jobname = $1`, [item.name]);
      checkedDb++;
      if (!ok) missing.push(`${item.kind} ${item.name} (${item.system})`);
    }
  } finally {
    await client.end();
  }
} else if (!process.argv.includes('--skip-if-no-db') && sqlKinds.length) {
  console.error('SUPABASE_DB_URL is not set: cannot check the database half of the contract.');
  process.exitCode = 1;
}

console.log(
  missing.length
    ? `✖ docs/SYSTEMS.md lists ${missing.length} item(s) that do not exist:\n  ${missing.join('\n  ')}`
    : `✔ docs/SYSTEMS.md contract: ${items.length} items, all exist (${checkedDb} checked in the database).`,
);
if (missing.length) process.exitCode = 1;
