/**
 * Characterization tests for the console's pure helpers: they freeze what the
 * code does TODAY. Do not edit an expected value to make one pass; if the
 * behaviour is meant to change, say so in the PR
 * ("Protected change: <system> — <why>") and get Zach's OK.
 */

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { asksForOffAppPayment } from '@/lib/fee-test-metrics';
import { maskNumber, slaTone, softMatch } from '@/lib/idv';
import { normaliseMsisdn } from '@/lib/infobip';
import { REASON_CODES, reasonFrom } from '@/lib/moderation';
import { OPT_OUT_LINE, withOptOut } from '@/lib/sms';

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

describe('ID verification review', () => {
  test('SLA tone: grey under 24 h, amber 24-48 h, red over 48 h', () => {
    assert.deepEqual([slaTone(null), slaTone(hoursAgo(2)), slaTone(hoursAgo(30)), slaTone(hoursAgo(49))], ['grey', 'grey', 'amber', 'red']);
  });
  test('soft match ignores case, spaces and punctuation', () => {
    assert.equal(softMatch('12 345-678', '12345678'), true);
    assert.equal(softMatch('Jane W. Doe', 'JANE W DOE'), true);
    assert.equal(softMatch('', ''), false);
    assert.equal(softMatch('123', '124'), false);
  });
  test('ID numbers are masked to first and last character', () => {
    assert.deepEqual([maskNumber('12345678'), maskNumber('123'), maskNumber(''), maskNumber(null)], ['1••••••8', '123', '—', '—']);
  });
});

describe('Admin sign-in: phone numbers', () => {
  test('normalised to 254 7xx / 1xx, else null', () => {
    assert.deepEqual(
      [normaliseMsisdn('0712 345 678'), normaliseMsisdn('+254 712 345678'), normaliseMsisdn('712345678'), normaliseMsisdn('0112345678'), normaliseMsisdn('0612345678'), normaliseMsisdn('12345')],
      ['254712345678', '254712345678', '254712345678', '254112345678', null, null],
    );
  });
});

describe('Money: off-app payment detection (fee test metrics)', () => {
  test('flags requests to pay outside E-Space', () => {
    for (const t of ['Pay me directly', 'send the money to my mpesa', 'use paybill 123456', 'call 0712345678', 'my till number is 55555']) {
      assert.equal(asksForOffAppPayment(t), true, t);
    }
  });
  test('does not flag normal chat', () => {
    for (const t of ['Is it still available?', 'Can I view it on Saturday?', 'I will pay through the app']) {
      assert.equal(asksForOffAppPayment(t), false, t);
    }
  });
});

describe('Moderation reasons', () => {
  test('the reason codes, in order', () => {
    assert.deepEqual(REASON_CODES.map((r) => r.value), [
      'fake_listing', 'stolen_photos', 'wrong_location', 'price_bait', 'off_platform_payment', 'duplicate',
      'inappropriate', 'identity_mismatch', 'verified_ok', 'owner_request', 'other',
    ]);
  });
  test('a reason is required; "other" needs a note', () => {
    const form = (code: string, note = '') => {
      const f = new FormData();
      f.set('reasonCode', code);
      f.set('reasonNote', note);
      return f;
    };
    assert.deepEqual(reasonFrom(form('duplicate')), { code: 'duplicate', notes: null });
    assert.equal(reasonFrom(form('nonsense')), null);
    assert.equal(reasonFrom(form('other')), null);
    assert.deepEqual(reasonFrom(form('other', 'seen twice')), { code: 'other', notes: 'seen twice' });
  });
});

describe('SMS marketing', () => {
  test('every marketing SMS ends with the opt-out line, once', () => {
    assert.equal(OPT_OUT_LINE, 'Reply STOP to opt out.');
    assert.equal(withOptOut('New homes in Kilimani'), 'New homes in Kilimani\nReply STOP to opt out.');
    assert.equal(withOptOut('Hi\nReply STOP to opt out.'), 'Hi\nReply STOP to opt out.');
  });
});
