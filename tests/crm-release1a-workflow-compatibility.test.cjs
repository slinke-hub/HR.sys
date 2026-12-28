/* eslint-env node */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const dashboard = read('src/crm-dashboard.jsx');
const app = read('js/app.js');
const db = read('js/db.js');
const stageMigration = read('supabase/migrations/20260905130000_crm_pipeline_stages.sql');
const workflowMigration = read('supabase/migrations/20260917090000_shared_business_logic_services.sql');

// The shared mobile dashboard retains the old storage mapping. Web V2 groups
// both states under Discussion without changing the raw workflow state.
const pipeline = require('../src/crm-v2/pipeline.mjs');
assert.match(dashboard, /key: 'DISCUSSION', dbStage: 'DISCUSSION'/);
assert.match(dashboard, /key: 'PRESENTATION', dbStage: 'NEGOTIATION'/);
for (const raw of ['PITCH','PROPOSAL','PRESENTATION','DISCUSSION','NEGOTIATION']) {
  assert.equal(pipeline.visibleStage(raw), 'DISCUSSION');
}
assert.match(dashboard, /key: 'WON', dbStage: 'WON'/);
assert.match(dashboard, /key: 'LOST', dbStage: 'LOST'/);
assert.match(stageMigration, /'NEGOTIATION', 'WON', 'LOST'/);
// Both underlying Discussion states allow the one-step return to Qualification.
for (const raw of ['DISCUSSION', 'NEGOTIATION']) {
  assert.deepEqual(pipeline.destinations(raw), ['QUALIFICATION', 'WON', 'LOST']);
}
for (const raw of ['WON', 'LOST']) assert.deepEqual(pipeline.destinations(raw), []);

// Release 1a functions are historical. The current handoff uses the guarded
// quote and proposal RPC and the order form, never a direct Won stage write.
assert.match(app, /await window\.prepareCrmOrderModal\(dealId, oldStage\)/);
assert.match(app, /await db\.startCrmQuoteProposalAndAdvance\(dealId\)/);
assert.match(workflowMigration, /CREATE OR REPLACE FUNCTION public\.start_deal_approval/);
assert.match(workflowMigration, /CREATE OR REPLACE FUNCTION public\.finalize_crm_deal_approval/);
assert.match(workflowMigration, /UPDATE public\.crm_deals SET stage = 'NEGOTIATION', workflow_status = 'APPROVED'/);
assert.match(db, /rpc\('start_crm_quote_proposal_and_advance'/);
assert.doesNotMatch(db, /rpc\('(start|finalize)_deal_approval'/);
assert.match(db, /rpc\('mark_crm_deal_lost'/);
assert.match(db, /rpc\('change_crm_deal_stage'/);

// Won/Lost handling stays present in both the client workflow and database API.
assert.match(workflowMigration, /CREATE OR REPLACE FUNCTION public\.change_crm_deal_stage/);
assert.match(workflowMigration, /CREATE OR REPLACE FUNCTION public\.mark_crm_deal_lost/);
assert.match(workflowMigration, /'NEGOTIATION', 'WON', 'LOST'/);

console.log('CRM Negotiation, approvals, Won/Lost, and historical-stage compatibility checks passed.');
