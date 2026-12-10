import { NextResponse, type NextRequest } from 'next/server';

import { getOps } from '@/lib/ops/auth';
import { checkAndPush } from '@/lib/ops/push';
import { sb } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

/** POST: save this browser's push subscription for the signed-in admin. */
export async function POST(request: NextRequest) {
  const ops = await getOps();
  if (!ops || ops.preview) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  const sub = (await request.json().catch(() => null)) as { endpoint?: string; keys?: { p256dh?: string; auth?: string } } | null;
  if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys.auth) return NextResponse.json({ error: 'Bad subscription.' }, { status: 400 });
  const res = await sb('ops_push_subscriptions', {
    query: 'on_conflict=endpoint',
    method: 'POST',
    body: { user_id: ops.userId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, user_agent: request.headers.get('user-agent')?.slice(0, 200) ?? null },
  });
  return res.error ? NextResponse.json({ error: res.error }, { status: 500 }) : NextResponse.json({ ok: true });
}

/** GET: Vercel Cron (Authorization: Bearer CRON_SECRET) checks for alerts and pushes them. */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ error: 'Not allowed' }, { status: 401 });
  return NextResponse.json({ pushed: await checkAndPush() });
}
