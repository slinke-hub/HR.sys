import assert from 'node:assert/strict';
import test from 'node:test';
import {
  filterPreviewDocuments,
  getPreviewDocument,
  initialDocumentPreview,
  resolveDocumentsPreviewState,
  setPreviewDocumentReadState,
} from '../src/features/documentsPreview.ts';

test('document preview fixtures are synthetic, unique, categorized, and dated', () => {
  assert.equal(new Set(initialDocumentPreview.map(document => document.id)).size, initialDocumentPreview.length);
  assert.ok(initialDocumentPreview.every(document => document.id.startsWith('sample-')));
  assert.ok(initialDocumentPreview.every(document => /^\d{4}-\d{2}-\d{2}$/.test(document.publishedAt)));
  assert.deepEqual(initialDocumentPreview.map(document => document.category), ['policy', 'handbook', 'safety']);
});

test('document filters return all, unread, or read local previews', () => {
  assert.equal(filterPreviewDocuments(initialDocumentPreview, 'all').length, 3);
  assert.deepEqual(filterPreviewDocuments(initialDocumentPreview, 'unread').map(document => document.id), ['sample-policy-01', 'sample-safety-01']);
  assert.deepEqual(filterPreviewDocuments(initialDocumentPreview, 'read').map(document => document.id), ['sample-handbook-01']);
});

test('document read state updates immutably and does not mark unavailable content read', () => {
  const readPolicy = setPreviewDocumentReadState(initialDocumentPreview, 'sample-policy-01', true);
  assert.equal(initialDocumentPreview[0].isRead, false);
  assert.equal(readPolicy[0].isRead, true);
  assert.notEqual(readPolicy, initialDocumentPreview);

  const unavailable = setPreviewDocumentReadState(initialDocumentPreview, 'sample-safety-01', true);
  assert.equal(unavailable[2].isRead, false);
  assert.deepEqual(setPreviewDocumentReadState(initialDocumentPreview, 'missing', true), initialDocumentPreview);
  assert.equal(setPreviewDocumentReadState(readPolicy, 'sample-policy-01', false)[0].isRead, false);
});

test('document lookup and preview states distinguish empty, offline, error, and forbidden cases', () => {
  assert.equal(getPreviewDocument(initialDocumentPreview, 'sample-policy-01')?.availability, 'available');
  assert.equal(getPreviewDocument(initialDocumentPreview, 'unknown'), undefined);
  const base = { accessAllowed: true, loading: false, error: null, offline: false, documents: initialDocumentPreview };
  assert.equal(resolveDocumentsPreviewState({ ...base, loading: true }), 'loading');
  assert.equal(resolveDocumentsPreviewState({ ...base, accessAllowed: false }), 'forbidden');
  assert.equal(resolveDocumentsPreviewState({ ...base, error: new Error('local failure') }), 'error');
  assert.equal(resolveDocumentsPreviewState({ ...base, offline: true }), 'offline');
  assert.equal(resolveDocumentsPreviewState({ ...base, documents: [] }), 'empty');
  assert.equal(resolveDocumentsPreviewState(base), 'ready');
});
