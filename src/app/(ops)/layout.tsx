import type { ReactNode } from 'react';

import { OpsFrame } from '@/components/ops/frame';

export const dynamic = 'force-dynamic';

export default function OpsLayout({ children }: { children: ReactNode }) {
  return <OpsFrame>{children}</OpsFrame>;
}
