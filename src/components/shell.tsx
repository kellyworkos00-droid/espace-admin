import type { ReactNode } from 'react';

import { OpsFrame } from './ops/frame';

/**
 * Legacy pages (marketing SMS, calendar sync, acquisition, messages, fee rules,
 * photo checks) render inside the new ops frame, so the whole console shares
 * one sidebar, one sign-in and one look.
 */
export function Shell({ children }: { children: ReactNode; badges?: Record<string, number> }) {
  return (
    <OpsFrame>
      <div className="legacy-page px-4 py-6 md:px-7">{children}</div>
    </OpsFrame>
  );
}
