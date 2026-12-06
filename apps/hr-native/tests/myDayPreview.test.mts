import assert from 'node:assert/strict';
import test from 'node:test';
import { initialPreviewWork, nextPreviewWorkStatus } from '../src/features/myDayPreview.ts';
import { initialTaskPreview, previewWorkActions } from '../src/features/taskPreview.ts';

test('My Day starts with synthetic tasks only and unique local IDs', () => {
  assert.equal(initialPreviewWork, initialTaskPreview);
  const ids = initialPreviewWork.map(item => item.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(initialPreviewWork.map(item => item.status), ['inProgress', 'ready', 'waiting', 'completed']);
});

test('preview task start, resume, and complete transitions do not reopen completed work', () => {
  assert.equal(nextPreviewWorkStatus('ready'), 'inProgress');
  assert.equal(nextPreviewWorkStatus('waiting'), 'inProgress');
  assert.equal(nextPreviewWorkStatus('blocked'), 'inProgress');
  assert.equal(nextPreviewWorkStatus('inProgress'), 'completed');
  assert.equal(nextPreviewWorkStatus('completed'), 'completed');
});

test('My Day actions match established active, waiting, blocked, and completed task behavior', () => {
  assert.deepEqual(previewWorkActions('ready'), ['start', 'waiting', 'blocked', 'complete']);
  assert.deepEqual(previewWorkActions('inProgress'), ['waiting', 'blocked', 'complete']);
  assert.deepEqual(previewWorkActions('waiting'), ['resume']);
  assert.deepEqual(previewWorkActions('blocked'), ['resume']);
  assert.deepEqual(previewWorkActions('completed'), []);
});
