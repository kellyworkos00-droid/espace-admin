import { NextResponse } from 'next/server';

import { getOps } from '@/lib/ops/auth';
import { opsActivity } from '@/lib/ops/data';

export const dynamic = 'force-dynamic';

export async function GET() {
  if (!(await getOps())) return NextResponse.json([], { status: 401 });
  const { data } = await opsActivity(8);
  return NextResponse.json(data ?? []);
}
