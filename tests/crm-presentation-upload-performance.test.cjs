const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../js/db.js'), 'utf8');
const helperStart = source.indexOf('async function uploadCrmPresentationFile(bucket, path, file, contentType, onProgress) {');
const helperEnd = source.indexOf('\nif (window.hrRuntimeConfigError)', helperStart);
const methodStart = source.indexOf('    async replaceDealPresentationAttachments(');
const methodEnd = source.indexOf('    async archiveDealAttachments', methodStart);
assert(helperStart >= 0 && helperEnd > helperStart);
assert(methodStart >= 0 && methodEnd > methodStart);

let activeUploads = 0;
let maximumActiveUploads = 0;
let uploadCount = 0;
let resumableUploadCount = 0;
const rpcCalls = [];
const storage = {
  async upload() {
    activeUploads += 1;
    uploadCount += 1;
    maximumActiveUploads = Math.max(maximumActiveUploads, activeUploads);
    await new Promise(resolve => setTimeout(resolve, 15));
    activeUploads -= 1;
    return { error: null };
  },
  async remove() { return { error: null }; }
};
const client = {
  storage: { from: () => storage },
  async rpc(name, args) {
    rpcCalls.push({ name, args });
    return { data: { id: `attachment-${rpcCalls.length}` }, error: null };
  }
};
const context = {
  CRM_RESUMABLE_UPLOAD_CHUNK_BYTES: 6 * 1024 * 1024,
  CRM_PRESENTATION_PARALLEL_UPLOADS: 2,
  CRM_PRESENTATION_MIME_TYPES: new Set(['application/pdf']),
  supabaseClient: client,
  validateStorageUploadFile: () => null,
  getStorageUploadMimeType: () => 'application/pdf',
  createStorageReference: (bucket, objectPath) => `${bucket}/${objectPath}`,
  uploadCrmPresentationFileResumable: async (bucket, objectPath) => {
    resumableUploadCount += 1;
    return `${bucket}/${objectPath}`;
  },
  crypto: { randomUUID: (() => { let id = 0; return () => `synthetic-${++id}`; })() },
  console,
  Date,
  Promise,
  Set,
  Math,
  Number,
  String,
  Error
};
const methodObject = vm.runInNewContext(`({${source.slice(methodStart, methodEnd)}\n})`, context);
vm.runInNewContext(source.slice(helperStart, helperEnd), context);

(async () => {
  const progress = [];
  const entries = ['a.pdf', 'b.pdf', 'c.pdf'].map(name => ({
    file: { name, size: 1024, type: 'application/pdf' },
    category: 'PROPOSAL',
    description: 'Synthetic test file'
  }));
  const result = await methodObject.replaceDealPresentationAttachments('synthetic-deal', 'synthetic-user', entries, {
    preserveExisting: true,
    onProgress: update => progress.push(update)
  });

  assert.equal(result.success, true);
  assert.equal(uploadCount, 3);
  assert.equal(maximumActiveUploads, 2, 'presentation files should upload in a bounded parallel batch');
  assert.equal(rpcCalls.filter(call => call.name === 'register_crm_deal_attachment_secure').length, 3);
  assert.equal(progress.at(-1).totalBytesUploaded, progress.at(-1).totalBytes);
  assert.equal(progress.at(-1).percent, 100);

  const largeFile = { name: 'large.pdf', size: 7 * 1024 * 1024, type: 'application/pdf' };
  await context.uploadCrmPresentationFile('crm-deal-files', 'synthetic-large', largeFile, 'application/pdf');
  assert.equal(resumableUploadCount, 1, 'larger files must keep the resumable upload path');
  console.log('CRM_PRESENTATION_UPLOAD_FAST_PATH_AND_BOUNDED_PARALLELISM=PASS');

  const quote = { ...entries[0], category: 'QUOTATION' };
  const submit = files => methodObject.replaceDealPresentationAttachments(
    'synthetic-deal', 'synthetic-user', files, { preserveExisting: true, enterDiscussion: true }
  );
  for (const files of [[quote], [quote,entries[1]]]) {
    rpcCalls.length = 0;
    const saved = await submit(files);
    assert.equal(saved.discussionSubmitted, true);
    assert.equal(rpcCalls.length, 1);
    assert.equal(rpcCalls[0].name, 'submit_crm_discussion_quotation');
    assert.equal(rpcCalls[0].args.p_deal_id, 'synthetic-deal');
    assert.deepEqual(Array.from(rpcCalls[0].args.p_files, row => row.category), files.map(f => f.category));
  }
  context.console = { error() {} };
  const removed = [];
  storage.remove = async paths => { removed.push(...paths); };
  for (const status of [403,0,504]) {
    client.rpc = async () => ({ error: new Error('Synthetic failure'), status });
    assert.equal((await submit([quote])).success, false);
    assert.equal(removed.length, 1, 'A lost response must not delete a possibly committed quotation');
  }
  let commits = 0;
  client.rpc = async () => { commits++; };
  storage.upload = async () => ({ error: new Error('Synthetic upload failure') });
  assert.equal((await submit([quote])).success, false);
  assert.equal(commits, 0);
  console.log('CRM_DISCUSSION_SINGLE_SUBMISSION_AND_UPLOAD_FAILURE=PASS');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
