import type { ReactNode } from 'react';

export function LoginFrame({ title, line, children }: { title: string; line: string; children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-black px-4 text-text">
      <div className="flex w-full max-w-[400px] flex-col gap-5 rounded-[16px] border border-border bg-card p-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-[8px] bg-green text-[16px] font-bold text-black">e</div>
          <div className="flex flex-col">
            <span className="text-[14px] font-semibold">E-Space</span>
            <span className="text-[11px] text-faint">Operations</span>
          </div>
        </div>
        <div>
          <h1 className="m-0 text-[20px] font-semibold">{title}</h1>
          <p className="mt-1 mb-0 text-muted">{line}</p>
        </div>
        {children}
      </div>
    </main>
  );
}
