import { NextResponse } from 'next/server';

import { getOps } from '@/lib/ops/auth';
import { opsCounts } from '@/lib/ops/data';

export const dynamic = 'force-dynamic';

export async function GET() {
  if (!(await getOps())) return NextResponse.json({ error: 'signed out' }, { status: 401 });
  const { data } = await opsCounts();
  return NextResponse.json(data ?? {});
}
