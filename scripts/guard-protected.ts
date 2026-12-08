/**
 * Claude Code PreToolUse hook for Edit | Write | MultiEdit | NotebookEdit
 * (wired in .claude/settings.json through scripts/guard-protected.sh).
 *
 * Reads the tool call from stdin. If the target file matches
 * docs/PROTECTED_PATHS and is not unlocked in .claude/unlock (with a reason),
 * exits 2: Claude Code then blocks the call and shows Claude the message.
 * An existing migration is never editable, unlock or not. A NEW migration
 * file may be written.
 *
 * Sets process.exitCode instead of calling process.exit(): on Windows,
 * process.exit() with stdin still open trips a libuv assertion.
 */

import fs from 'node:fs';
import path from 'node:path';

import { MIGRATION_RE, matchProtected, readProtectedPaths, readUnlock, repoRelative } from './protected-lib.ts';

function check(): { code: number; message?: string } {
  const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();

  let input: { tool_input?: { file_path?: string; notebook_path?: string } } = {};
  try {
    input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  } catch {
    return { code: 0 }; // not a tool call we understand: never block on our own bug
  }

  const target = input.tool_input?.file_path ?? input.tool_input?.notebook_path;
  if (!target) return { code: 0 };

  // Windows drive letters differ in case (d:\ vs D:\): retry case-folded.
  const rel = repoRelative(root, target) ?? repoRelative(root.toLowerCase(), target.toLowerCase());
  if (!rel) return { code: 0 };

  // A new migration is how the database is meant to change (append-only).
  if (MIGRATION_RE.test(rel) && !fs.existsSync(path.join(root, rel))) return { code: 0 };
  if (MIGRATION_RE.test(rel)) {
    return {
      code: 2,
      message:
        `Protected system (${rel}): existing migrations are append-only and are never edited, even with an unlock. ` +
        'Write a NEW file instead: supabase/migrations/<yyyymmddhhmm>_<name>.sql (a changed RPC is a new versioned RPC, e.g. get_home_feed_v2). See CLAUDE.md rule 4.',
    };
  }

  const hit = matchProtected(readProtectedPaths(root), rel);
  if (!hit) return { code: 0 };

  const unlock = readUnlock(root).find((u) => u.re.test(rel));
  if (unlock?.reason) return { code: 0 };

  return {
    code: 2,
    message:
      `Protected system (${rel}) — ${hit.system}. Read docs/SYSTEMS.md. Only edit if the task names this system; ` +
      `add it to .claude/unlock with a reason, e.g.\n  ${rel}  # <task>: <why>` +
      (unlock ? `\n(.claude/unlock lists ${unlock.glob} but gives no reason, so it does not unlock it.)` : ''),
  };
}

const result = check();
if (result.message) process.stderr.write(`${result.message}\n`);
process.exitCode = result.code;
