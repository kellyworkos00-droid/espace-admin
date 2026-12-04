import { requireAdmin } from '@/lib/auth';
import { loadTestMetrics, testMetricsCsv } from '@/lib/fee-test-metrics';

export const dynamic = 'force-dynamic';

/** The rental-test metrics (spec section 10) as CSV, one row per month plus a summary. */
export async function GET() {
  await requireAdmin();
  const metrics = await loadTestMetrics();
  const day = new Date().toISOString().slice(0, 10);
  return new Response(testMetricsCsv(metrics), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="espace-rental-test-${day}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
