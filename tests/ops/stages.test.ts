/**
 * Matatu stages (20 Dec 2026): what the console accepts before saving a stage.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { inKenya, parseCoordinates, readStage } from '@/lib/ops/stages';

test('a pasted Google Maps link or "lat, lng" gives the point', () => {
  assert.deepEqual(parseCoordinates('https://www.google.com/maps/@-1.2195,36.8892,17z'), { lat: -1.2195, lng: 36.8892 });
  assert.deepEqual(parseCoordinates('https://maps.google.com/?q=-1.2195,36.8892'), { lat: -1.2195, lng: 36.8892 });
  assert.deepEqual(parseCoordinates('https://www.google.com/maps/place/X/data=!3d-1.2195!4d36.8892'), { lat: -1.2195, lng: 36.8892 });
  assert.deepEqual(parseCoordinates('-1.2195, 36.8892'), { lat: -1.2195, lng: 36.8892 });
  assert.equal(parseCoordinates('Roysambu'), null);
});

test('a stage needs a name and a point in Kenya', () => {
  assert.deepEqual(readStage({ name: '  Roysambu   stage ', lat: '-1.2195', lng: '36.8892', point: '' }), { ok: true, value: { name: 'Roysambu stage', lat: -1.2195, lng: 36.8892 } });
  assert.equal(readStage({ name: 'R', lat: '-1.2', lng: '36.8', point: '' }).ok, false);
  assert.equal(readStage({ name: 'Roysambu', lat: '', lng: '', point: '' }).ok, false);
  // Swapped latitude and longitude is the commonest mistake: refused.
  assert.equal(readStage({ name: 'Roysambu', lat: '36.8892', lng: '-1.2195', point: '' }).ok, false);
  assert.equal(inKenya(51.5, -0.12), false);
  // The pasted link wins over the fields.
  assert.deepEqual(readStage({ name: 'Githurai stage', lat: '', lng: '', point: '-1.2008, 36.9170' }), { ok: true, value: { name: 'Githurai stage', lat: -1.2008, lng: 36.917 } });
});
