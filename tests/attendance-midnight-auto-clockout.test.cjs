const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const migration = fs.readFileSync(
    path.join(root, 'supabase', 'migrations', '20261201150000_attendance_midnight_auto_clockout.sql'),
    'utf8'
);
const priorMigration = fs.readFileSync(
    path.join(root, 'supabase', 'migrations', '20261130100000_attendance_auto_clockout_on_next_day.sql'),
    'utf8'
);

assert.match(migration, /CREATE OR REPLACE FUNCTION public\.process_attendance_midnight_auto_clockouts\(\)/);
assert.match(migration, /attendance_row\.date < v_today_riyadh/);
assert.match(migration, /\(attendance_row\.date \+ 1\)::timestamp AT TIME ZONE 'Asia\/Riyadh'/);
assert.match(migration, /'0 21 \* \* \*'/);
assert.match(migration, /'attendance-midnight-auto-clockout'/);
assert.match(migration, /REVOKE ALL ON FUNCTION public\.process_attendance_midnight_auto_clockouts\(\) FROM PUBLIC, anon, authenticated, service_role/);

const clockInBody = migration.split('CREATE OR REPLACE FUNCTION public.clock_in_with_previous_day_auto_clockout')[1];
assert.ok(clockInBody, 'the existing clock-in RPC must be replaced');
assert.match(clockInBody, /previous\.date < v_today/);
assert.match(clockInBody, /\(previous\.date \+ 1\)::timestamp AT TIME ZONE 'Asia\/Riyadh'/);
assert.doesNotMatch(clockInBody, /clock_out_time\s*=\s*v_now/);
assert.match(priorMigration, /clock_out_time\s*=\s*v_now/);

console.log('Midnight auto-clock-out migration preserves Riyadh day boundary and replaces close-on-next-login timestamp behavior.');
