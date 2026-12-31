/**
 * Verification in the console (31 Dec 2026): the display words, stuck kinds,
 * SLA tones and the review-time setting.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readReviewTime, STUCK_KIND, verificationLabel, verificationTone, waitingTone } from '@/lib/ops/verification-status';

test('stored values keep their names; the console shows plain words', () => {
  assert.equal(verificationLabel('none'), 'Not started');
  assert.equal(verificationLabel('pending'), 'Waiting');
  assert.equal(verificationLabel('approved'), 'Verified');
  assert.equal(verificationLabel('rejected'), 'Not approved');
  // Old names and junk are never shown as Verified.
  for (const old of ['verified', 'submitted', 'true', '', null, undefined]) assert.equal(verificationLabel(old as string), 'Not started');
  assert.equal(verificationTone('approved'), 'green');
  assert.equal(verificationTone('verified'), 'grey');
});

test('stuck kinds have names, and the Waiting tab keeps its SLA tones', () => {
  assert.equal(STUCK_KIND.no_queue_item, 'Waiting, but nothing in the queue');
  assert.equal(STUCK_KIND.missing_files, 'Submission missing photos');
  const now = Date.parse('2026-12-31T12:00:00Z');
  assert.equal(waitingTone('2026-12-31T00:00:00Z', now), 'grey'); // 12 h
  assert.equal(waitingTone('2026-12-30T10:00:00Z', now), 'amber'); // 26 h
  assert.equal(waitingTone('2026-12-29T10:00:00Z', now), 'red'); // 50 h
});

test('the review time is short and plain', () => {
  assert.deepEqual(readReviewTime('  24   hours '), { ok: true, value: '24 hours' });
  assert.equal(readReviewTime('2 days').ok, true);
  assert.equal(readReviewTime('x').ok, false);
  assert.equal(readReviewTime('<script>').ok, false);
});
