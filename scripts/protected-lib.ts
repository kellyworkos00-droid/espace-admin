/**
 * Shared by the Claude Code hook (guard-protected.ts) and CI
 * (protected-diff-check.ts): reads docs/PROTECTED_PATHS, .claude/unlock and the
 * `contract` blocks in docs/SYSTEMS.md. Node built-ins only.
 */

import fs from 'node:fs';
import path from 'node:path';

export type ProtectedPath = { glob: string; system: string; re: RegExp };
export type Unlock = { glob: string; reason: string; re: RegExp };
export type ContractItem = { system: string; kind: string; name: string; file?: string };

/** Migrations are append-only: an existing one can never be edited, unlock or not. */
export const MIGRATION_RE = /^(SUPABASE_[^/]*\.sql|supabase\/migrations\/.+\.sql)$/;

export function globToRegExp(glob: string): RegExp {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      // "**/" matches zero or more folders; a trailing "**" matches anything.
      if (glob[i + 2] === '/') {
        re += '(?:.*/)?';
        i += 2;
      } else {
        re += '.*';
        i += 1;
      }
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

/** "d:\\E-Space\\e-space\\src\\x.ts" -> "src/x.ts" (null when outside the repo). */
export function repoRelative(root: string, file: string): string | null {
  const abs = path.resolve(root, file);
  const rel = path.relative(path.resolve(root), abs);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return rel.split(path.sep).join('/');
}

export function parseProtectedPaths(text: string): ProtectedPath[] {
  const out: ProtectedPath[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const hash = line.indexOf('#');
    const glob = (hash === -1 ? line : line.slice(0, hash)).trim();
    const system = hash === -1 ? 'Unnamed' : line.slice(hash + 1).trim();
    out.push({ glob, system, re: globToRegExp(glob) });
  }
  return out;
}

export function readProtectedPaths(root: string): ProtectedPath[] {
  const file = path.join(root, 'docs', 'PROTECTED_PATHS');
  return fs.existsSync(file) ? parseProtectedPaths(fs.readFileSync(file, 'utf8')) : [];
}

export function matchProtected(paths: ProtectedPath[], rel: string): ProtectedPath | null {
  return paths.find((p) => p.re.test(rel)) ?? null;
}

/**
 * .claude/unlock: one entry per line, "<path or glob>  # <reason>" (or
 * "<path> — <reason>"). An entry without a reason does not unlock anything.
 */
export function readUnlock(root: string): Unlock[] {
  const file = path.join(root, '.claude', 'unlock');
  if (!fs.existsSync(file)) return [];
  const out: Unlock[] = [];
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^(\S+)\s+(?:#|—|--|-)\s*(.+)$/);
    out.push({ glob: m ? m[1] : line.split(/\s+/)[0], reason: m ? m[2].trim() : '', re: globToRegExp(m ? m[1] : line.split(/\s+/)[0]) });
  }
  return out;
}

/** Every ```contract block in SYSTEMS.md, tagged with the "## N. Name" it sits under. */
export function parseContract(markdown: string): ContractItem[] {
  const out: ContractItem[] = [];
  let system = '';
  let inBlock = false;
  for (const raw of markdown.split(/\r?\n/)) {
    const heading = raw.match(/^#{2,3}\s+(?:\d+\.\s+)?(.+?)\s*$/);
    if (!inBlock && heading) system = heading[1].replace(/\s*\(.*\)$/, '');
    if (raw.trim() === '```contract') {
      inBlock = true;
      continue;
    }
    if (inBlock && raw.trim() === '```') {
      inBlock = false;
      continue;
    }
    if (!inBlock) continue;
    const parts = raw.trim().split(/\s+/);
    if (parts.length < 2) continue;
    const [kind, a, b] = parts;
    if (kind === 'export') out.push({ system, kind, file: a, name: b });
    else out.push({ system, kind, name: a });
  }
  return out;
}

/** Normalised system name for loose matching ("Search and map" ~ "search & map"). */
export function systemKey(name: string): string {
  return name.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();
}
