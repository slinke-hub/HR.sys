import assert from 'node:assert/strict';
import test from 'node:test';
import { filterPreviewTasks, initialTaskPreview, parseTaskFilter, setPreviewTaskStatus, setPreviewTaskWorkState, togglePreviewTask } from '../src/features/taskPreview.ts';

test('task preview contains unique synthetic tasks and filters by local status', () => {
  assert.equal(new Set(initialTaskPreview.map(task => task.id)).size, initialTaskPreview.length);
  assert.deepEqual(initialTaskPreview.map(task => task.status), ['inProgress', 'ready', 'waiting', 'completed']);
  assert.equal(filterPreviewTasks(initialTaskPreview, 'all').length, 4);
  assert.equal(filterPreviewTasks(initialTaskPreview, 'open').length, 3);
  assert.equal(filterPreviewTasks(initialTaskPreview, 'done').length, 1);
});

test('task completion toggles immutably in preview state only', () => {
  const next = togglePreviewTask(initialTaskPreview, 1);
  assert.equal(initialTaskPreview[0].status, 'inProgress');
  assert.equal(next[0].status, 'completed');
  assert.notEqual(next, initialTaskPreview);
  assert.deepEqual(togglePreviewTask(next, 999), next);
  assert.equal(togglePreviewTask(next, 1)[0].status, 'ready');
});

test('dashboard task filter links accept open and done and safely default unknown values', () => {
  assert.equal(parseTaskFilter('open'), 'open');
  assert.equal(parseTaskFilter(['done']), 'done');
  assert.equal(parseTaskFilter('waiting'), 'all');
  assert.equal(parseTaskFilter(undefined), 'all');
});

test('waiting and blocked preview states keep reason details locally and clear them on resume', () => {
  const waiting = setPreviewTaskWorkState(initialTaskPreview, 1, 'waiting', 'CLIENT', 'Waiting for a reply');
  assert.equal(waiting[0].status, 'waiting');
  assert.equal(waiting[0].workReason, 'CLIENT');
  assert.equal(waiting[0].workNote, 'Waiting for a reply');
  assert.equal(initialTaskPreview[0].status, 'inProgress');

  const blocked = setPreviewTaskWorkState(waiting, 1, 'blocked', 'TECHNICAL_PROBLEM', '  Local note  ');
  assert.equal(blocked[0].workReason, 'TECHNICAL_PROBLEM');
  assert.equal(blocked[0].workNote, 'Local note');
  const resumed = setPreviewTaskStatus(blocked, 1, 'inProgress');
  assert.equal(resumed[0].workReason, undefined);
  assert.equal(resumed[0].workNote, undefined);
});
