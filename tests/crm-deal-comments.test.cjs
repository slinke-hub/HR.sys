/* eslint-env node */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const migration = fs.readFileSync(path.join(root, 'supabase/migrations/20261209160000_crm_pipeline_and_deal_comments.sql'), 'utf8');
const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
const db = fs.readFileSync(path.join(root, 'js/db.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const dashboard = fs.readFileSync(path.join(root, 'src/crm-dashboard.jsx'), 'utf8');

assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.crm_deal_watchers/);
assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.crm_deal_comments/);
assert.match(migration, /FOREIGN KEY \(parent_comment_id, deal_id\)/);
assert.match(migration, /public\.can_access_crm\(p_user_id\)/);
assert.match(migration, /deal\.assigned_to = p_user_id/);
assert.match(migration, /watcher\.user_id = p_user_id/);
assert.match(migration, /viewer\.id = assignee\.manager_id/);
assert.match(migration, /viewer\.id = department\.head_id/);
assert.doesNotMatch(migration, /assignee_ids/);
assert.doesNotMatch(migration, /UPPER\(COALESCE\(viewer\.role/);
assert.match(migration, /Not authorized to comment on this deal/);
assert.match(migration, /Not authorized to manage watchers for this deal/);
assert.match(migration, /REVOKE ALL ON public\.crm_deal_watchers, public\.crm_deal_comments FROM PUBLIC, anon, authenticated/);
assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.add_crm_deal_comment_secure\(uuid, text, uuid\) TO authenticated/);
assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.set_crm_deal_watcher_secure\(uuid, uuid, boolean\) TO authenticated/);

assert.match(db, /rpc\('get_crm_deal_collaboration_secure'/);
assert.match(db, /rpc\('add_crm_deal_comment_secure'/);
assert.match(db, /rpc\('set_crm_deal_watcher_secure'/);
assert.match(html, /id="dealCommentsSection"/);
assert.match(html, /onsubmit="submitCrmDealComment\(event\)"/);
assert.match(app, /window\.submitCrmDealComment = async function/);
assert.match(app, /window\.addCrmDealWatcher = async function/);
assert.match(app, /window\.setCrmDealWatcher = async function/);
assert.doesNotMatch(html, /presentationClientIdentityFiles|presentationIdentityProjectVisible/);
assert.match(html, /id="presentationQuoteFile"/);
assert.match(dashboard, /key: 'DISCUSSION', dbStage: 'DISCUSSION'/);
assert.match(dashboard, /if \(value === 'NEGOTIATION'\) return 'PRESENTATION'/);
assert.doesNotMatch(migration, /ALTER TABLE public\.crm_deals DROP CONSTRAINT/);
assert.doesNotMatch(migration, /CREATE OR REPLACE FUNCTION public\.(change_crm_deal_stage|create_project_from_won_deal_v2|enforce_deal_workflow_transition)/);

console.log('CRM deal comment and watcher contracts passed.');
