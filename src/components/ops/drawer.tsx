'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';

/**
 * Side drawer. Rows open it by URL (?open=<id>), so every drawer can be shared
 * or bookmarked; closing goes back to the list URL.
 */
export function Drawer({ title, closeHref, children, width = 480 }: { title: string; closeHref: string; children: ReactNode; width?: number }) {
  const router = useRouter();
  return (
    <Dialog.Root open onOpenChange={(open) => !open && router.push(closeHref, { scroll: false })}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60" />
        <Dialog.Content
          style={{ maxWidth: width }}
          className="fixed top-0 right-0 bottom-0 z-50 flex w-full flex-col gap-4 overflow-y-auto border-l border-border bg-card p-5 text-text shadow-none focus:outline-none"
        >
          <div className="flex items-start justify-between gap-3">
            <Dialog.Title className="m-0 text-[16px] font-semibold">{title}</Dialog.Title>
            <Dialog.Close aria-label="Close" className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] border border-border bg-black text-text hover:bg-raised">
              <X size={16} strokeWidth={1.75} />
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">{title}</Dialog.Description>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
