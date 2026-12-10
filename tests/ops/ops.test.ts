/**
 * Tests for the ops console's pure logic: money formatting, role access, the
 * 12 h idle limit, TOTP, payout webhooks, the refund gate and the payout mode.
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { allPass } from '@/lib/ops/refund';
import { age, change, initials, kes, signed, until, waitTone } from '@/lib/ops/format';
import { payoutMode, quoteFee, signWebhook, webhookValid } from '@/lib/ops/payouts';
import { IDLE_LIMIT_MS, canOpen, decodeClaims, idleExpired, lastTotpAt } from '@/lib/ops/session';
import { totpAt, totpValid } from '@/lib/ops/totp';

describe('money and time formatting', () => {
  test('KES with grouping and real minus signs', () => {
    assert.equal(kes(52500), 'KES 52,500');
    assert.equal(kes(0), 'KES 0');
    assert.equal(kes(-137), '−KES 137');
    assert.equal(signed(52500), '+52,500');
    assert.equal(signed(-137), '−137');
  });
  test('percent change, waits and countdowns', () => {
    assert.equal(change(118, 100), 18);
    assert.equal(change(96, 100), -4);
    assert.equal(change(5, 0), null);
    const now = Date.parse('2026-12-09T12:00:00Z');
    assert.equal(age('2026-12-09T10:00:00Z', now), '2 h');
    assert.equal(age('2026-11-28T12:00:00Z', now), '11 d');
    assert.equal(until('2026-12-09T13:12:00Z', now), '1 h 12 m');
    assert.equal(waitTone('2026-12-08T10:00:00Z', now), 'amber');
    assert.equal(waitTone('2026-12-05T10:00:00Z', now), 'red');
    assert.equal(initials('Kelly Wanjiru'), 'KW');
  });
});

describe('roles and sessions', () => {
  test('owner opens everything; others only their pages', () => {
    assert.equal(canOpen('owner', '/withdraw'), true);
    assert.equal(canOpen('finance', '/withdraw'), false);
    assert.equal(canOpen('finance', '/payouts'), true);
    assert.equal(canOpen('verifier', '/verifications'), true);
    assert.equal(canOpen('verifier', '/finance'), false);
    assert.equal(canOpen('support', '/support'), true);
    assert.equal(canOpen('support', '/settings'), false);
  });
  test('12 h idle limit', () => {
    const now = Date.now();
    assert.equal(IDLE_LIMIT_MS, 12 * 3600 * 1000);
    assert.equal(idleExpired(String(now - 11 * 3600 * 1000), now), false);
    assert.equal(idleExpired(String(now - 13 * 3600 * 1000), now), true);
    assert.equal(idleExpired(undefined, now), true);
  });
  test('reads aal and the last TOTP time from a token', () => {
    const payload = Buffer.from(JSON.stringify({ sub: 'u', aal: 'aal2', amr: [{ method: 'password', timestamp: 100 }, { method: 'totp', timestamp: 200 }] })).toString('base64url');
    const claims = decodeClaims(`x.${payload}.y`);
    assert.equal(claims?.aal, 'aal2');
    assert.equal(lastTotpAt(claims), 200_000);
  });
});

describe('TOTP (local preview only)', () => {
  test('RFC 6238 test vector and window', () => {
    // RFC 6238 SHA-1 secret "12345678901234567890" in base32; T=59 -> 287082 (last 6 of 94287082).
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    assert.equal(totpAt(secret, 59_000), '287082');
    assert.equal(totpValid(secret, '287082', 59_000), true);
    assert.equal(totpValid(secret, '000000', 59_000), false);
    assert.equal(totpValid(secret, 'abc', 59_000), false);
  });
});

describe('payouts', () => {
  test('webhooks must be signed', () => {
    const body = JSON.stringify({ withdrawal: 'w', status: 'paid' });
    assert.equal(webhookValid(body, signWebhook(body)), true);
    assert.equal(webhookValid(body, signWebhook(body + ' ')), false);
    assert.equal(webhookValid(body, null), false);
  });
  test('mode: manual in production unless forced; mock elsewhere', () => {
    const save = { ...process.env };
    process.env.VERCEL_ENV = 'production';
    delete process.env.OPS_PAYOUT_MODE;
    assert.equal(payoutMode(), 'manual');
    process.env.VERCEL_ENV = 'preview';
    assert.equal(payoutMode(), 'mock');
    process.env.OPS_PAYOUT_MODE = 'manual';
    assert.equal(payoutMode(), 'manual');
    Object.assign(process.env, save);
  });
  test('fees: quoted in mock, charged by eConfirm in manual', () => {
    assert.deepEqual(quoteFee('mock', 'mpesa'), { kes: 50, quoted: true });
    assert.deepEqual(quoteFee('manual', 'bank'), { kes: 0, quoted: false });
  });
});

describe('refund gate', () => {
  const ok = { escrow_held: true, settled: true, single_live_refund: true, amount_ok: true, abuse_ok: true, history_30d: 0 };
  test('every check must pass before Refund now', () => {
    assert.equal(allPass(ok), true);
    for (const k of ['escrow_held', 'settled', 'single_live_refund', 'amount_ok', 'abuse_ok'] as const) {
      assert.equal(allPass({ ...ok, [k]: false }), false, k);
    }
  });
});
