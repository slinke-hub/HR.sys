'use strict';
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

// The private readiness scripts are deliberately outside the public repository.
// Always run the tracked contracts. An explicit or partial fixture set must fail
// if anything it needs is missing. Never execute these scripts from a unit test.
function checkStaging(name, check) {
  const configured = process.env.HR_STAGING_FIXTURES;
  const dir = configured || path.join(__dirname, '..', 'supabase', 'staging');
  const skip = !configured && !fs.existsSync(dir)
    ? 'Private fixture directory unavailable. Set HR_STAGING_FIXTURES to include this check.'
    : false;
  test(name + ' private staging contracts', { skip }, () => {
    check(file => fs.readFileSync(path.join(dir, file), 'utf8'));
  });
}

// Staging and reviewed migrations have different environment headers.
function compareMigration(reviewed, fixture) {
  const statements = sql => sql.split(/\r?\n/).filter(line => !/^\s*(--|$)/.test(line)).join('\n');
  assert.ok(statements(reviewed) === statements(fixture), 'Staging SQL differs from the reviewed migration');
}

module.exports = { checkStaging, compareMigration };
