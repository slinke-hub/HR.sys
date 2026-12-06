import assert from 'node:assert/strict';
import test from 'node:test';
import { previewProfile, resolveProfilePreviewStatus } from '../src/features/profilePreview.ts';

test('profile preview uses local sample identity and no live employee data', () => {
  assert.equal(previewProfile.status, 'preview');
  assert.equal(previewProfile.initials, 'AK');
  assert.match(previewProfile.email, /example\.test$/);
});

test('profile preview fails closed without explicit local access', () => {
  assert.equal(resolveProfilePreviewStatus(undefined, 'success'), 'forbidden');
  assert.equal(resolveProfilePreviewStatus(false, 'success'), 'forbidden');
});

test('profile preview distinguishes ready, offline, and error states', () => {
  assert.equal(resolveProfilePreviewStatus(true, 'success'), 'ready');
  assert.equal(resolveProfilePreviewStatus(true, 'offline'), 'offline');
  assert.equal(resolveProfilePreviewStatus(true, 'error'), 'error');
});
