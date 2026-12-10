import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

import { getOps } from '@/lib/ops/auth';
import { COOKIE_ACCESS } from '@/lib/ops/session';

export const dynamic = 'force-dynamic';

/**
 * The admin's own Supabase access token, so the browser can join the private
 * Realtime topic 'ops' (RLS: admins only). Never the service role key.
 */
export async function GET() {
  const ops = await getOps();
  if (!ops) return NextResponse.json({ token: null }, { status: 401 });
  if (ops.preview) return NextResponse.json({ token: null });
  return NextResponse.json({ token: (await cookies()).get(COOKIE_ACCESS)?.value ?? null });
}
