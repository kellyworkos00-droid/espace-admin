'use client';

import { useState } from 'react';

import { btn } from './ui';

function toKey(base64: string) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

/** "Notify this device": new verifications, failed payouts, critical health alerts. */
export function PushToggle({ publicKey }: { publicKey: string }) {
  const [state, setState] = useState<string | null>(null);
  if (!publicKey) return <p className="m-0 text-[12px] text-faint">Push is off: set OPS_VAPID_PUBLIC_KEY and OPS_VAPID_PRIVATE_KEY on Vercel to turn it on.</p>;
  const enable = async () => {
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) return setState('This browser can’t receive push. On iPhone, add the console to the Home Screen first.');
      if ((await Notification.requestPermission()) !== 'granted') return setState('Notifications are blocked for this site.');
      const reg = await navigator.serviceWorker.register('/sw.js');
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(publicKey) });
      const res = await fetch('/api/ops/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sub.toJSON()) });
      setState(res.ok ? 'This device will get alerts.' : 'Could not save the subscription.');
    } catch (e) {
      setState(e instanceof Error ? e.message : 'Failed.');
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={enable} className={btn.secondary}>
        Notify this device
      </button>
      {state ? <span className="text-muted">{state}</span> : null}
    </div>
  );
}
