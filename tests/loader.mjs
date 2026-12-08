/**
 * Lets node:test import the console's modules the way Next does:
 *   - "@/x" resolves to src/x(.ts|.tsx|/index.ts);
 *   - "server-only" and the Supabase wrapper resolve to stubs, so pure logic
 *     can be tested without a server or the service-role key.
 * Registered by tests/register.mjs (node --import ./tests/register.mjs).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STUBS = {
  'server-only': 'server-only.mjs',
  '@/lib/supabase': 'supabase.mjs',
};

function firstExisting(base) {
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  return null;
}

export async function resolve(specifier, context, next) {
  if (STUBS[specifier]) {
    return { url: pathToFileURL(path.join(ROOT, 'tests', 'stubs', STUBS[specifier])).href, shortCircuit: true };
  }
  if (specifier.startsWith('@/')) {
    const found = firstExisting(path.join(ROOT, 'src', specifier.slice(2)));
    if (found) return { url: pathToFileURL(found).href, shortCircuit: true };
  }
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && !path.extname(specifier) && context.parentURL?.startsWith('file:')) {
    const found = firstExisting(path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier));
    if (found) return { url: pathToFileURL(found).href, shortCircuit: true };
  }
  return next(specifier, context);
}
