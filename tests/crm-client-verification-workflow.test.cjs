/* eslint-env node */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const migration = read('supabase/migrations/20261212160000_crm_client_verification_workflow.sql');
const app = read('js/app.js');
const db = read('js/db.js');
const index = read('index.html');
const i18n = read('js/data.js');

assert.match(migration, /verification_status IN \('UNVERIFIED', 'VERIFIED', 'NEEDS_CORRECTION'\)/);
assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.crm_client_verification_events/);
assert.match(migration, /ALTER TABLE public\.crm_client_verification_events ENABLE ROW LEVEL SECURITY/);
assert.match(migration, /REVOKE ALL ON TABLE public\.crm_client_verification_events FROM PUBLIC, anon, authenticated/);
assert.match(migration, /CREATE OR REPLACE FUNCTION public\.crm_client_verification_reviewer/);
assert.match(migration, /profile\.role[\s\S]*HR MANAGER/);
assert.match(migration, /CREATE OR REPLACE FUNCTION public\.crm_client_dto\(p_client public\.crm_clients\)/);
assert.match(migration, /'created_by_employee',[\s\S]*'assigned_employee',[\s\S]*'verification_status',[\s\S]*'verified_by_name'/);
assert.doesNotMatch(migration.match(/CREATE OR REPLACE FUNCTION public\.crm_client_dto[\s\S]*?\$\$;/)?.[0] || '', /'verification_note'|'verified_by',/);
assert.match(migration, /CREATE TRIGGER crm_client_verification_invalidate_identity_change[\s\S]*BEFORE UPDATE OF name, email, phone, company/);
assert.match(migration, /NEW\.verification_status := 'UNVERIFIED'/);
assert.match(migration, /p_name_confirmed IS DISTINCT FROM true[\s\S]*p_contact_confirmed IS DISTINCT FROM true[\s\S]*p_identity_confirmed IS DISTINCT FROM true/);
assert.match(migration, /NULLIF\(BTRIM\(COALESCE\(v_client\.phone, ''\)\), ''\) IS NULL[\s\S]*NULLIF\(BTRIM\(COALESCE\(v_client\.email, ''\)\), ''\) IS NULL/);
assert.match(migration, /v_status = 'NEEDS_CORRECTION' AND v_note IS NULL/);
assert.match(migration, /CREATE OR REPLACE FUNCTION public\.get_crm_client_verification_history/);
assert.match(migration, /REVOKE ALL ON FUNCTION public\.get_crm_client_verification_history\(uuid\) FROM PUBLIC, anon/);
assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.review_crm_client_verification\(uuid,text,boolean,boolean,boolean,text\) TO authenticated/);
assert.match(migration, /get_crm_client_growth_scoreboard_base/);
assert.match(migration, /client\.verification_status = 'VERIFIED'[\s\S]*client\.verified_at >= p_period_start[\s\S]*client\.verified_at < p_period_end/);
assert.match(migration, /client\.created_by = v_employee_id/);
assert.match(migration, /jsonb_set\(v_result, '\{verified_metric_available\}', 'true'::jsonb, true\)/);

assert.match(app, /const canCurrentUserReviewClientVerification = \(\) => canCurrentUserViewClientGrowthScoreboard\(\)/);
assert.match(app, /canCurrentUserReviewClientVerification\(\) \? `<button[\s\S]*openCRMClientVerification/);
assert.match(app, /window\.openCRMClientVerification = async function \(clientId\)/);
assert.match(app, /if \(!canCurrentUserReviewClientVerification\(\)\)/);
assert.match(app, /required = isVerified/);
assert.match(app, /note\.required = select\?\.value === 'NEEDS_CORRECTION'/);
assert.match(app, /db\.reviewClientVerification\(clientId, status, checks, note\)/);
assert.match(app, /window\.switchClientWorkspaceTab\('growth', growthTab\)/);
assert.match(db, /rpc\('review_crm_client_verification'/);
assert.match(db, /rpc\('get_crm_client_verification_history'/);
assert.match(index, /js\/app\.js\?v=2026121216/);
assert.match(i18n, /crm_verify_status_unverified:[\s\S]*crm_verify_status_verified:[\s\S]*crm_verify_status_needs_correction:/);
assert.match(i18n, /crm_verify_status_heading:[\s\S]*crm_verify_status_unverified:[\s\S]*crm_verify_status_verified:[\s\S]*crm_verify_status_needs_correction:/);

console.log('CRM client verification workflow checks passed.');
