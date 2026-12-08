/**
 * Claude Code Stop hook (wired in .claude/settings.json through
 * scripts/verify-on-stop.sh): every time Claude finishes, run
 * `npm run verify:fast` so the session ends knowing whether anything broke.
 *
 * - Skipped when nothing changed since the last green run (git HEAD + working
 *   tree hash in .claude/.verify-stamp), so a chat-only turn costs nothing.
 * - Green: prints a one-line result for Zach.
 * - Red: blocks the stop ONCE (stop_hook_active guards the loop) and gives
 *   Claude the tail of the output, so it fixes it or reports it.
 * - Reminds when .claude/unlock is not empty: it must be empty at the end of a task.
 */

import { execSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { readUnlock } from './protected-lib.ts';

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const stampFile = path.join(root, '.claude', '.verify-stamp');

process.on('uncaughtException', (e) => {
  if (!(e instanceof Done)) {
    process.stderr.write(String(e?.stack ?? e));
    process.exitCode = 1;
  }
});

let input: { stop_hook_active?: boolean } = {};
try {
  input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
} catch {
  input = {};
}

// Never process.exit(): on Windows it trips a libuv assertion while stdin is open.
function say(obj: Record<string, unknown>): never {
  process.stdout.write(JSON.stringify(obj));
  throw new Done();
}
class Done extends Error {}

const git = (args: string) => execSync(`git ${args}`, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
let stamp = '';
try {
  stamp = crypto.createHash('sha256').update(git('rev-parse HEAD')).update(git('status --porcelain')).update(git('diff HEAD')).digest('hex');
} catch {
  stamp = String(Date.now());
}

const unlocked = readUnlock(root);
const unlockNote = unlocked.length ? ` .claude/unlock still lists ${unlocked.map((u) => u.glob).join(', ')}: empty it before the task ends.` : '';

if (fs.existsSync(stampFile) && fs.readFileSync(stampFile, 'utf8').trim() === stamp) {
  say({ systemMessage: `verify:fast: nothing changed since the last green run.${unlockNote}` });
}

const started = Date.now();
const run = spawnSync('npm run verify:fast', { cwd: root, shell: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const seconds = Math.round((Date.now() - started) / 1000);
const output = `${run.stdout ?? ''}\n${run.stderr ?? ''}`;

if (run.status === 0) {
  fs.mkdirSync(path.dirname(stampFile), { recursive: true });
  fs.writeFileSync(stampFile, stamp);
  const tests = output.match(/ℹ pass (\d+)/)?.[1];
  const lint = output.match(/✖ \d+ problems \((\d+) errors?, (\d+) warnings?\)/);
  say({
    systemMessage: `✔ verify:fast green in ${seconds}s: typecheck ok, lint ${lint ? `${lint[1]} errors / ${lint[2]} warnings` : 'ok'}, ${tests ?? '?'} tests passed.${unlockNote}`,
  });
}

const tail = output.trim().split(/\r?\n/).slice(-40).join('\n');
if (!input.stop_hook_active) {
  say({
    decision: 'block',
    reason: `npm run verify:fast FAILED (${seconds}s). Fix it, or tell Zach exactly what is red and why, before finishing.\n\n${tail}`,
  });
}
say({ systemMessage: `✖ verify:fast is RED (${seconds}s); reported to Claude once already.${unlockNote}` });
