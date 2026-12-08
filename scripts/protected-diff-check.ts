/**
 * CI guard for pull requests (.github/workflows/verify.yml). Fails when:
 *
 *   1. an EXISTING migration (SUPABASE_*.sql at the root, or
 *      supabase/migrations/*.sql) was modified, renamed or deleted. No override.
 *   2. something in a `contract` block of docs/SYSTEMS.md was removed or
 *      renamed: an export gone from its file, an Edge Function folder gone, or
 *      new SQL that drops / renames a listed RPC, table, view, column, trigger
 *      or cron job. Override, for a removal Zach approved:
 *        Protected removal: <name> — <why>
 *   3. a file in docs/PROTECTED_PATHS changed and the PR body has no line
 *        Protected change: <System> — <why>
 *      for that file's system. (New migration files are exempt: adding one is
 *      how the database is meant to change.)
 *
 *   node scripts/protected-diff-check.ts --base <sha|ref> --head <sha|ref> [--body-file f] [--report f]
 *   PR body can also come from $PR_BODY. Node built-ins only (runs before npm ci).
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { MIGRATION_RE, matchProtected, parseContract, parseProtectedPaths, systemKey, type ContractItem } from './protected-lib.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const arg = (name: string, fallback?: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const base = arg('base', 'origin/main')!;
const head = arg('head', 'HEAD')!;
const bodyFile = arg('body-file');
const reportFile = arg('report');
const body = bodyFile && fs.existsSync(bodyFile) ? fs.readFileSync(bodyFile, 'utf8') : (process.env.PR_BODY ?? '');

const git = (...args: string[]) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const show = (ref: string, file: string) => {
  try {
    return git('show', `${ref}:${file}`);
  } catch {
    return null;
  }
};

// ---------------------------------------------------------------- what changed
type Change = { status: string; path: string; from?: string };
const changes: Change[] = git('diff', '--name-status', '-M', `${base}...${head}`)
  .split('\n')
  .filter(Boolean)
  .map((line) => {
    const [status, a, b] = line.split('\t');
    return status.startsWith('R') ? { status: 'R', from: a, path: b } : { status: status[0], path: a };
  });

const failures: string[] = [];
const notes: string[] = [];

// ---------------------------------------------------------------- 1. migrations are append-only
const newMigrations: string[] = [];
for (const c of changes) {
  const old = c.from ?? c.path;
  if (MIGRATION_RE.test(old) && c.status !== 'A') {
    failures.push(`**Migration edited:** \`${old}\` was ${({ M: 'modified', D: 'deleted', R: `renamed to \`${c.path}\`` } as Record<string, string>)[c.status] ?? c.status}. Existing migrations are append-only (CLAUDE.md rule 4). Write a new file in \`supabase/migrations/\` instead.`);
  }
  if (MIGRATION_RE.test(c.path) && c.status === 'A') newMigrations.push(c.path);
}

// ---------------------------------------------------------------- 2. contract: nothing listed may disappear
const contract: ContractItem[] = [];
const seen = new Set<string>();
for (const md of [show(base, 'docs/SYSTEMS.md'), show(head, 'docs/SYSTEMS.md')]) {
  for (const item of md ? parseContract(md) : []) {
    const key = `${item.kind}:${item.file ?? ''}:${item.name}`;
    if (!seen.has(key)) {
      seen.add(key);
      contract.push(item);
    }
  }
}

const removalOk = (name: string) => new RegExp(`^\\s*Protected removal:\\s*\\S*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b.*?\\s[—–-]+\\s*\\S`, 'im').test(body);

// Lines ADDED to SQL files by this PR (the only way the database changes).
const addedSql = changes
  .filter((c) => c.status !== 'D' && /\.sql$/i.test(c.path))
  .flatMap((c) => git('diff', '-U0', `${base}...${head}`, '--', c.path).split('\n').filter((l) => l.startsWith('+') && !l.startsWith('+++')).map((l) => ({ file: c.path, line: l.slice(1) })));

const exportedIn = (text: string, name: string) =>
  new RegExp(`export\\s+(?:default\\s+)?(?:async\\s+)?(?:function\\*?|const|let|var|class|type|interface|enum)\\s+${name}\\b`).test(text) ||
  new RegExp(`export\\s*\\{[^}]*\\b${name}\\b[^}]*\\}`).test(text);

for (const item of contract) {
  const label = `\`${item.kind} ${item.file ? `${item.file} ` : ''}${item.name}\` (${item.system})`;
  let problem: string | null = null;

  if (item.kind === 'export' && item.file) {
    const before = show(base, item.file);
    const after = show(head, item.file);
    if (before && exportedIn(before, item.name) && !(after && exportedIn(after, item.name))) {
      problem = after ? `no longer exported from \`${item.file}\`` : `\`${item.file}\` was deleted`;
    }
  } else if (item.kind === 'edge') {
    const file = `supabase/functions/${item.name}/index.ts`;
    if (show(base, file) && !show(head, file)) problem = `Edge Function \`${file}\` was deleted`;
  } else {
    const n = item.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const [table, column] = item.kind === 'column' ? item.name.split('.') : [];
    const patterns: RegExp[] =
      item.kind === 'column'
        ? [
            new RegExp(`alter\\s+table\\s+(?:only\\s+)?(?:if\\s+exists\\s+)?(?:public\\.)?"?${table}"?[\\s\\S]*\\bdrop\\s+(?:column\\s+)?(?:if\\s+exists\\s+)?"?${column}"?\\b`, 'i'),
            new RegExp(`alter\\s+table\\s+(?:only\\s+)?(?:if\\s+exists\\s+)?(?:public\\.)?"?${table}"?[\\s\\S]*\\brename\\s+(?:column\\s+)?"?${column}"?\\s+to\\b`, 'i'),
          ]
        : item.kind === 'cron'
          ? [new RegExp(`cron\\.unschedule\\s*\\(\\s*'${n}'`, 'i')]
          : item.kind === 'trigger'
            ? [new RegExp(`drop\\s+trigger\\s+(?:if\\s+exists\\s+)?"?${n}"?\\b`, 'i'), new RegExp(`alter\\s+trigger\\s+"?${n}"?\\b[\\s\\S]*\\brename\\b`, 'i')]
            : [
                new RegExp(`drop\\s+(?:function|procedure|table|view|materialized\\s+view)\\s+(?:if\\s+exists\\s+)?(?:public\\.)?"?${n}"?\\b`, 'i'),
                new RegExp(`alter\\s+(?:function|procedure|table|view|materialized\\s+view)\\s+(?:if\\s+exists\\s+)?(?:public\\.)?"?${n}"?\\b[^;]*\\brename\\s+to\\b`, 'i'),
              ];
    const hit = addedSql.find((l) => patterns.some((p) => p.test(l.line)));
    if (hit) problem = `dropped or renamed in \`${hit.file}\`: \`${hit.line.trim().slice(0, 140)}\``;
  }

  if (problem) {
    if (removalOk(item.name)) notes.push(`Removal approved in the PR body: ${label} — ${problem}`);
    else failures.push(`**Contract broken:** ${label} ${problem}. Removing or renaming a protected item needs its own PR with \`Protected removal: ${item.name} — <why>\` and Zach's OK (CLAUDE.md rules 1 and 4).`);
  }
}

// ---------------------------------------------------------------- 3. protected files need a "Protected change" line
const protectedPaths = parseProtectedPaths(show(base, 'docs/PROTECTED_PATHS') ?? fs.readFileSync(path.join(ROOT, 'docs', 'PROTECTED_PATHS'), 'utf8'));
const declared = [...body.matchAll(/^\s*Protected change:\s*(.+?)\s+[—–-]+\s+(\S.*)$/gim)].map((m) => ({ system: systemKey(m[1]), why: m[2].trim() }));

const touched = new Map<string, string[]>(); // system -> files
for (const c of changes) {
  for (const p of new Set([c.path, c.from].filter(Boolean) as string[])) {
    if (MIGRATION_RE.test(p) && c.status === 'A') continue; // a new migration is allowed
    const hit = matchProtected(protectedPaths, p);
    if (hit) touched.set(hit.system, [...(touched.get(hit.system) ?? []), `${c.status} ${p}`]);
  }
}
for (const [system, files] of touched) {
  const key = systemKey(system);
  const ok = declared.some((d) => d.system.includes(key) || key.includes(d.system));
  if (!ok && !system.startsWith('Database migrations')) {
    failures.push(`**Protected system touched without a reason:** ${system} (${files.length} file${files.length > 1 ? 's' : ''}). Add to the PR body: \`Protected change: ${system} — <why>\``);
  }
}

// ---------------------------------------------------------------- report
const lines: string[] = ['<!-- protected-diff-check -->', `## Protected systems check: ${failures.length ? '❌ failed' : '✅ passed'}`, ''];
lines.push(`Compared \`${base.slice(0, 12)}\`…\`${head.slice(0, 12)}\`: ${changes.length} file(s) changed.`, '');
if (failures.length) lines.push('### Must fix', ...failures.map((f) => `- ${f}`), '');
lines.push('### Protected files touched');
if (touched.size === 0) lines.push('- none');
for (const [system, files] of touched) {
  const reason = declared.find((d) => d.system.includes(systemKey(system)) || systemKey(system).includes(d.system));
  lines.push(`- **${system}**${reason ? ` — declared: _${reason.why}_` : ''}`, ...files.map((f) => `  - \`${f}\``));
}
if (newMigrations.length) lines.push('', '### New migrations (allowed)', ...newMigrations.map((m) => `- \`${m}\``));
if (notes.length) lines.push('', '### Notes', ...notes.map((n) => `- ${n}`));
lines.push('', 'Rules: [CLAUDE.md](../blob/HEAD/CLAUDE.md) · Systems: [docs/SYSTEMS.md](../blob/HEAD/docs/SYSTEMS.md)');
const report = lines.join('\n');

if (reportFile) fs.writeFileSync(reportFile, report);
console.log(report);
process.exitCode = failures.length ? 1 : 0;
