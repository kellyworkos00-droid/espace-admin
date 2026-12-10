import { NextResponse, type NextRequest } from 'next/server';

import { getOps } from '@/lib/ops/auth';
import { opsSearch } from '@/lib/ops/data';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  if (!(await getOps())) return NextResponse.json({ error: 'signed out' }, { status: 401 });
  const q = (request.nextUrl.searchParams.get('q') ?? '').slice(0, 80);
  const { data } = await opsSearch(q);
  return NextResponse.json(data ?? { people: [], bookings: [], listings: [] });
}
