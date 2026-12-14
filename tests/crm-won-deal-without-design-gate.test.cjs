const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');
const migration = read('supabase/migrations/20261210110000_crm_proposal_without_auto_design_task.sql');
const app = read('js/app.js');
const dbClient = read('js/db.js');
const data = read('js/data.js');
const html = read('index.html');
const productionApprovalAcl = read('supabase/migrations/20261117110000_crm_simplified_production_workflow.sql');

// The live upload handoff validates the actor and both documents without
// calling the MQ-08 task RPC. Its readiness helper uses transaction/actor/deal context.
assert.match(migration, /CREATE OR REPLACE FUNCTION public\.start_crm_quote_proposal_and_advance/);
const handoff = migration.match(/CREATE OR REPLACE FUNCTION public\.start_crm_quote_proposal_and_advance[\s\S]*?AS \$body\$([\s\S]*?)\n    \$body\$;/)?.[1] || '';
assert.ok(handoff, 'Active upload handoff replacement must be present');
assert.doesNotMatch(handoff, /start_crm_quote_proposal\s*\(|ensure_crm_generated_task|create_crm_design_task_for_deal|INSERT\s+INTO\s+public\.tasks/i);
assert.match(handoff, /public\.can_access_crm\(auth\.uid\(\)\)/);
assert.match(handoff, /Deal assignment required/);
assert.match(handoff, /category = 'QUOTATION'[\s\S]*?file_url/);
assert.match(handoff, /category = 'PROPOSAL'[\s\S]*?description[\s\S]*?file_type LIKE 'image\/%'/);
assert.match(handoff, /approval_type = 'QUOTE_PROPOSAL'/);
assert.match(handoff, /workflow_status = 'DESIGN_IN_PROGRESS'/);
assert.match(handoff, /proposal_sent_at = COALESCE/);
assert.match(handoff, /INSERT INTO public\.crm_deal_activity/);
assert.match(handoff, /RETURN NULL/);
assert.match(migration, /crm_quote_proposal_file_handoff_context/);
assert.match(migration, /context\.backend_pid = pg_backend_pid\(\)[\s\S]*?context\.transaction_id = txid_current\(\)[\s\S]*?context\.actor_id = auth\.uid\(\)[\s\S]*?context\.deal_id = p_deal_id/);
assert.match(migration, /Submit all required Quote & Proposal fields and files before Negotiation/);
assert.match(migration, /REVOKE ALL ON TABLE hrsys_private\.crm_quote_proposal_file_handoff_context FROM PUBLIC, anon, authenticated, service_role/);
assert.doesNotMatch(migration, /CREATE OR REPLACE FUNCTION public\.(start_deal_approval|finalize_crm_deal_approval|decide_deal_approval)/);
assert.doesNotMatch(migration, /DELETE\s+FROM\s+public\.tasks|UPDATE\s+public\.tasks/i);

// The active app does not call the legacy approval RPC. The reviewed
// Production security migration revokes authenticated execution, so keep its
// legacy task side effect untouched unless live ACL evidence changes.
assert.doesNotMatch(app + dbClient, /rpc\(['"]decide_deal_approval['"]/);
assert.match(productionApprovalAcl, /REVOKE EXECUTE ON FUNCTION public\.decide_deal_approval\(uuid,text,text\) FROM PUBLIC,anon,authenticated/);
assert.match(productionApprovalAcl, /has_function_privilege\('authenticated','public\.decide_deal_approval\(uuid,text,text\)','EXECUTE'\)/);

// Project conversion keeps the quote/proposal documents and all existing
// project RPC code outside the guarded prerequisite replacement.
assert.match(migration, /Upload a quote document first/);
assert.match(migration, /Upload a proposal document first/);
assert.match(migration, /category = 'QUOTATION'[\s\S]*?NULLIF\(BTRIM\(file_url\), ''\) IS NOT NULL/);
assert.match(migration, /category = 'PROPOSAL'[\s\S]*?NULLIF\(BTRIM\(file_url\), ''\) IS NOT NULL/);
assert.match(migration, /v_old := \$old\$[\s\S]*?Complete the proposal Design and its required deliverables first[\s\S]*?\$old\$;/);
const projectReplacement = migration.match(/v_new := \$new\$([\s\S]*?)\$new\$;/g)?.at(-1) || '';
assert.doesNotMatch(projectReplacement, /design_task_id|submission_links|Complete the proposal Design/);
assert.doesNotMatch(migration, /(?:REVOKE|GRANT)\s+(?:EXECUTE\s+)?ON\s+FUNCTION|DROP POLICY|DROP TRIGGER/);

// The visible upload flow now describes the handoff without claiming a task
// was assigned, while preserving the explicit non-advancing task request.
assert.match(app, /Deal moved to Negotiation\. Quote & Proposal documents were submitted\./);
assert.doesNotMatch(app, /Deal moved to Negotiation\. The Quote & Proposal task was assigned to MQ-08\./);
assert.match(app, /db\.startCrmQuoteProposalAndAdvance\(dealId\)/);
assert.match(app, /db\.startCrmQuoteProposal\(dealId\)/);
assert.match(data, /crm_proposal_document_required: "Upload the proposal document\."/);
assert.match(data, /crm_proposal_document_required: "يرجى إرفاق مستند العرض الفني\."/);
for (const script of ['data', 'app']) {
  const version = html.match(new RegExp('js/' + script + '\\.js\\?v=(\\d+)'))?.[1];
  assert.ok(Number(version) >= 2026121011, script + ' must include the document handoff release');
}

console.log('Active CRM handoff, required documents, and task-free Won-deal checks passed.');
