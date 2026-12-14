/* eslint-env node */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const app = read('js/app.js');
const db = read('js/db.js');
const source = read('src/crm-dashboard.jsx');
const css = read('css/components.css');
const migration = read('supabase/migrations/20260910150000_crm_presentation_revision_status.sql');
const taskAssetsMigration = read('supabase/migrations/20260910160000_crm_design_task_assets.sql');
const identityMigration = read('supabase/migrations/20260910170000_crm_client_identity_attachments.sql');

// The old inline timeline timestamp was removed from the current app shell;
// the active CRM renderer now exposes the deal-linked task status control.
assert.match(app, /function renderDealWorkflowDesignTaskStatus\(workflow, isMq08Viewer\)/);
assert.match(app, /deal-presentation-quote-section/);
assert.match(app, /deal-presentation-proposal-section/);
assert.match(app, /deal-presentation-identity-section/);
assert.match(app, /<figcaption>[\s\S]*file\.description/);
assert.match(app, /db\.replaceDealPresentationAttachments\(dealId, currentUser\.id, replacementEntries/);
// Current task status controls authorize assignee/MQ-08 task updates through
// one shared predicate; the removed proposal-design boolean no longer exists.
assert.match(app, /function canMq08ChangeCrmDesignDealStatus\(task\)/);
assert.match(app, /task\.crm_workflow_kind === 'QUOTE_PROPOSAL_DESIGN'/);
assert.match(app, /<option value="LATE"[\s\S]*?crmDesignDealStatus/);

assert.match(db, /async replaceDealPresentationAttachments\(dealId, userId, entries, options = \{\}\)/);
assert.match(db, /rpc\('archive_crm_deal_attachments'/);
assert.match(db, /p_categories: replacementCategories/);
assert.doesNotMatch(db.match(/async replaceDealPresentationAttachments[\s\S]*?async logDealActivity/)?.[0] || '', /previousPaths|\.delete\(\)[\s\S]*previousIds/);
assert.match(db, /async fetchPendingCrmApprovals\(\)[\s\S]*rpc\('list_crm_deals_secure'\)/);
assert.match(db, /async fetchDealPresentationAttachments\(dealId\)/);
// Presentation assets now come through the authoritative secure attachment
// RPC; category filtering is applied to the returned DTOs.
assert.match(db, /rpc\('list_crm_deal_attachments_secure'/);
assert.match(db, /replaceClientIdentity === true/);

// Task details resolve presentation assets from the linked deal through the
// shared secure attachment service; the service is intentionally reusable for
// all linked CRM tasks, not only the design-task subtype.
assert.match(app, /task\.crm_deal_id[\s\S]*db\.fetchDealPresentationAttachments\(task\.crm_deal_id\)/);
assert.match(app, /task-crm-presentation-assets/);
assert.match(app, /class="task-crm-quote-files">\$\{crmProposalImages\.map/);
assert.match(app, /isJpeg\s*\? .<figure class="task-crm-proposal-image">.*<figcaption>/);
assert.match(app, /crmClientIdentityFiles/);
assert.match(app, /window\.downloadCrmAttachment = async function/);
assert.match(app, /data-download-url="\$\{escapeHTML\(file\.file_url\)\}"/);
assert.match(app, /task-crm-identity-actions/);
assert.match(app, /data-image-description="\$\{escapeHTML\(file\.description \|\| ''\)\}"/);

assert.match(source, /designTaskStatus/);
assert.match(source, /designIsLate/);
assert.match(source, /designCompleted/);
assert.match(source, /\['DISCUSSION', 'PRESENTATION'\]\.includes\(normalizeStage\(deal\.stage\)\) && deal\.design_task_id/);
assert.match(css, /\.deal-attachment-section/);
assert.match(css, /\.task-crm-presentation-assets/);
assert.match(css, /\.task-crm-proposal-gallery figcaption/);
assert.match(css, /\.deal-presentation-file-actions/);
assert.match(css, /\.task-crm-identity-actions/);

assert.match(migration, /ADD COLUMN IF NOT EXISTS design_task_status text/);
assert.match(migration, /CREATE OR REPLACE FUNCTION public\.sync_crm_design_task_status/);
assert.match(migration, /WHEN LOWER\(BTRIM\(COALESCE\(NEW\.status, ''\)\)\) = 'late' THEN 'LATE'/);
assert.match(migration, /stage = 'PITCH',[\s\S]*design_task_status = 'IN_PROGRESS'/);
assert.match(migration, /PERFORM public\.create_crm_design_task_for_deal\(v_deal\.id\)/);
assert.match(migration, /ELSE[\s\S]*workflow_status = 'APPROVED', stage = 'NEGOTIATION'/);
assert.match(migration, /Repair quote-and-proposal deals/);
assert.match(taskAssetsMigration, /CREATE POLICY crm_authorized_attachments_select/);
assert.match(taskAssetsMigration, /task\.crm_deal_id = crm_deal_attachments\.deal_id/);
assert.match(taskAssetsMigration, /task\.crm_workflow_kind = 'QUOTE_PROPOSAL_DESIGN'/);
assert.match(taskAssetsMigration, /auth\.uid\(\) IN \(task\.assignee_id, task\.created_by\)/);
assert.match(identityMigration, /ADD CONSTRAINT crm_deal_attachments_category_check/);
assert.match(identityMigration, /'CLIENT_IDENTITY'/);

console.log('CRM presentation revisions, asset replacement, and Design status checks passed.');
