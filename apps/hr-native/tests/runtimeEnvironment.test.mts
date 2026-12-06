import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveRuntimeEnvironment } from '../src/config/runtimeEnvironment.ts';

const key = 'public-test-key';

test('missing mode fails closed', () => {
  assert.deepEqual(resolveRuntimeEnvironment({}), { ready: false, mode: null, message: 'environment' });
});

test('unsupported production mode fails closed', () => {
  assert.equal(resolveRuntimeEnvironment({ mode: 'production' }).ready, false);
});

test('development only accepts the local Supabase project', () => {
  const result = resolveRuntimeEnvironment({
    mode: 'development',
    supabaseUrl: 'http://127.0.0.1:54321',
    anonKey: key,
  });
  assert.equal(result.ready, true);
  if (result.ready) assert.equal(result.mode, 'development');
});

test('development rejects remote projects until a Development project is verified', () => {
  assert.equal(resolveRuntimeEnvironment({
    mode: 'development',
    supabaseUrl: 'https://some-project.supabase.co',
    anonKey: key,
  }).ready, false);
});

test('staging accepts only the known Staging project URL', () => {
  const result = resolveRuntimeEnvironment({
    mode: 'staging',
    supabaseUrl: 'https://jcfyyxsuspukcmybyhjj.supabase.co',
    anonKey: key,
  });
  assert.equal(result.ready, true);
  if (result.ready) assert.equal(result.mode, 'staging');
});

test('staging rejects a mismatched project URL', () => {
  assert.equal(resolveRuntimeEnvironment({
    mode: 'staging',
    supabaseUrl: 'https://wrong-project.supabase.co',
    anonKey: key,
  }).ready, false);
});

test('missing public key fails closed', () => {
  assert.equal(resolveRuntimeEnvironment({
    mode: 'development',
    supabaseUrl: 'http://127.0.0.1:54321',
  }).ready, false);
});
