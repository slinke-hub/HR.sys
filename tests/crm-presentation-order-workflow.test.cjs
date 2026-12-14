/* eslint-env node */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const html = read('index.html');
const app = read('js/app.js');
const db = read('js/db.js');
const source = read('src/crm-dashboard.jsx');
const css = read('css/components.css');
const migration = read('supabase/migrations/20260909110000_crm_presentation_order_workflow.sql');
const autoDiscussionMigration = read('supabase/migrations/20260910110000_crm_approved_deals_auto_discussion.sql');
const wonProjectScheduleMigration = read('supabase/migrations/20260915140000_won_project_client_and_schedule.sql');
const eventEndScheduleMigration = read('supabase/migrations/20260915180000_won_project_event_end_schedule_defaults.sql');
const optionalEquipmentMigration = read('supabase/migrations/20260915190000_won_project_optional_equipment.sql');
const approvalRemovalMigration = read('supabase/migrations/20261122100000_crm_remove_deal_approval_gate.sql');

for (const id of [
  'crmPresentationChoiceModal', 'crmPresentationRequestModal', 'presentationQuoteFile',
  'presentationProposalDescriptions', 'crmOrderModal',
  'orderProjectAssignees', 'orderEventDate', 'orderEventEndDate', 'orderEventStartTime', 'orderInstallationTime',
  'orderUninstallationTime', 'orderClientName', 'orderClientCompany', 'orderClientEmail',
  'orderClientPhone', 'orderLocationUrl', 'orderLocationText',
  'orderEquipmentList', 'orderOutstandingAmount', 'editOrderOutstandingAmount', 'editOrderProjectAmount'
]) assert.match(html, new RegExp(`id="${id}"`), `Missing workflow field ${id}`);

for (const id of [
  'dealAttachmentCategory', 'dealQuoteUploadSection', 'dealQuoteUploadRows',
  'dealProposalUploadSection', 'dealProposalUploadRows', 'dealAttachmentUploadButton',
  'dealDocumentsSection'
]) assert.match(html, new RegExp(`id="${id}"`), `Missing multi-file upload field ${id}`);

assert.match(html, /name="orderInstallationType" value="INDOOR"/);
assert.match(html, /name="orderInstallationType" value="OUTDOOR"/);
assert.match(html, /name="orderInstallationType" value="INDOOR_OUTDOOR"/);
assert.match(html, /type="datetime-local" id="orderInstallationTime"/);
assert.match(html, /type="datetime-local" id="orderUninstallationTime"/);
assert.match(html, /id="orderEventDate"[^>]*onchange="syncCrmOrderScheduleDefaults\(\)"/);
assert.match(html, /id="orderEventEndDate"[^>]*required[^>]*dataset\.manual='true'/);
assert.match(html, /id="orderInstallationTime"[^>]*dataset\.manual='true'/);
assert.match(html, /id="orderUninstallationTime"[^>]*dataset\.manual='true'/);
assert.match(html, /class="crm-datetime-control"/);
assert.match(html, /class="crm-optional-badge" data-i18n="crm_optional_section"/);
assert.match(html, /data-i18n="crm_financial_optional_help"/);
assert.match(html, /data-i18n="crm_equipment_optional_help"/);
assert.doesNotMatch(app.match(/window\.addOrderEquipmentRow = function[\s\S]*?^};/m)?.[0] || '', /data-equipment-(?:item|quantity)[^>]*required/);
assert.doesNotMatch(app.match(/window\.prepareCrmOrderModal = async function[\s\S]*?^};/m)?.[0] || '', /window\.addOrderEquipmentRow\(\)/);
assert.doesNotMatch(app, /if \(!equipmentRows\.length\)/);
assert.match(app, /if \(!item && !quantity && !imageFile\) continue/);
assert.match(app, /if \(!item \|\| !quantity\) throw new Error\(t\('crm_equipment_row_incomplete'\)/);
assert.doesNotMatch(html.match(/id="orderProjectAmount"[^>]*>/)?.[0] || '', /required/);
assert.doesNotMatch(html.match(/id="orderPaidAmount"[^>]*>/)?.[0] || '', /required/);
assert.match(app, /projectAmount - paidAmount/);
assert.match(app, /syncOrderOutstandingAmount\(\)/);
assert.match(app, /syncEditOrderOutstandingAmount\(\)/);
assert.match(app, /applyBusinessFinancialVisibility\(document\.getElementById\('editOrderModal'\)\)/);
const orderSubmit = app.slice(app.indexOf('window.handleOrderSubmit ='), app.indexOf('window.showEditOrderModal ='));
const firstAwait = orderSubmit.search(/\bawait\b/);
assert.ok(firstAwait > 0);
const beforeAwait = orderSubmit.slice(0, firstAwait);
assert.match(beforeAwait, /event\.preventDefault\(\);/);
assert.match(beforeAwait, /const orderEpoch = viewSessionEpoch;/);
assert.match(beforeAwait, /const orderForm = event\.currentTarget;/, 'Retain the form before the first await');
assert.doesNotMatch(orderSubmit.slice(firstAwait), /event\.currentTarget/);
assert.match(app, /installation_type: orderForm\.querySelector\('\[name="orderInstallationType"\]:checked'\)/, 'Async order submit must not access event.currentTarget after yielding');
assert.match(app, /String\(shifted\.getFullYear\(\)\)\.padStart\(4, '0'\)/, 'Schedule defaults must keep a valid four-digit year');
assert.match(html, /crm-add-proposal-image[^>]*onclick="addProposalImageRow\(\)"/);
assert.match(html, /id="addProposalImageButton"[^>]*aria-controls="presentationProposalDescriptions"/);
assert.match(html, /id="presentationProposalDescriptions"[\s\S]*id="addProposalImageButton"/);
assert.match(html, /id="presentationQuoteFile"[\s\S]*id="presentationProposalSection"/);
assert.doesNotMatch(html, /presentationClientIdentityFiles|presentationIdentityProjectVisible/);
assert.match(html, /id="dealAttachmentCategory"[\s\S]*value="QUOTATION"[\s\S]*value="PROPOSAL"[\s\S]*value="QUOTE_PROPOSAL"/);
assert.doesNotMatch(html.match(/<select id="dealAttachmentCategory"[\s\S]*?<\/select>/)?.[0] || '', /TECHNICAL_PRESENTATION|PHOTO|OTHER/);
assert.match(html, /onclick="addDealQuoteUploadRow\(\)"/);
assert.match(html, /onclick="addDealProposalUploadRow\(\)"/);
assert.match(source, /requiresDetails = \['DISCUSSION', 'NEGOTIATION', 'WON', 'LOST'\]/);
assert.match(app, /if \(newStage === 'PITCH' \|\| newStage === 'PROPOSAL'\)[\s\S]*?historical_stage/);
assert.match(app, /documentsSection\.hidden = canonicalDealLifecycleStage\(activeDealWorkflowContext\?\.deal\?\.stage\) === 'LEAD'/);
assert.match(app, /window\.addProposalImageRow = function/);
assert.match(app, /scrollIntoView\(\{ behavior: 'smooth', block: 'nearest' \}\)/);
assert.match(app, /window\.addProposalImageRow\(false\)/);
assert.match(app, /window\.updateDealAttachmentUploadType = function/);
assert.match(app, /window\.addDealQuoteUploadRow = function/);
assert.match(app, /window\.addDealProposalUploadRow = function/);
assert.match(app, /needsQuote = uploadType === 'QUOTATION' \|\| uploadType === 'QUOTE_PROPOSAL'/);
assert.match(app, /needsProposal = uploadType === 'PROPOSAL' \|\| uploadType === 'QUOTE_PROPOSAL'/);
assert.match(app, /proposalEntries\.some\(entry => !entry\.description\)/);
assert.match(app, /data-proposal-image-row/);
assert.match(app, /data-proposal-file/);
assert.match(app, /data-proposal-description/);
assert.match(app, /proposalEntries\.some\(entry => !entry\.description\)/);
assert.match(app, /id="dealPresentationAssetsSummary"/);
assert.match(app, /function renderDealPresentationAssets\(attachments\)/);
assert.match(app, /category \|\| ''\)\.toUpperCase\(\) === 'QUOTATION'/);
assert.match(app, /category \|\| ''\)\.toUpperCase\(\) === 'PROPOSAL'/);
assert.match(app, /category \|\| ''\)\.toUpperCase\(\) === 'CLIENT_IDENTITY'/);
assert.doesNotMatch(app.match(/window\.handleCrmPresentationRequestSubmit = async function[\s\S]*?^};/m)?.[0] || '', /clientIdentityFiles|presentationIdentityProjectVisible|category: 'CLIENT_IDENTITY'/);
assert.match(app, /const clientIdentities = files\.filter\(file => String\(file\.category \|\| ''\)\.toUpperCase\(\) === 'CLIENT_IDENTITY'\)/);
assert.match(app, /deal-presentation-image-card/);
assert.match(app, /<figcaption>[\s\S]*file\.description/);
assert.match(app, /db\.startCrmQuoteProposal\(dealId\)/);
assert.doesNotMatch(app, /db\.decideCrmDesignTaskApproval\(|function areDealApprovalsComplete|function ensureApprovedDealIsInDiscussion/);
assert.doesNotMatch(app, /dealApprovalSteps|Historical approval decisions|Start Approval/);
assert.match(app, /db\.createProjectFromWonDealV2\(orderData, dealId\)/);
assert.match(app, /function shiftCrmOrderDateTime\(dateValue, timeValue, dayOffset\)/);
assert.match(app, /window\.syncCrmOrderScheduleDefaults = function/);
assert.match(app, /shiftCrmOrderDateTime\(eventDate, eventTime, -2\)/);
assert.match(app, /shiftCrmOrderDateTime\(eventEndDate, eventTime, 2\)/);
assert.match(app, /event_end_date: eventEndDate \|\| null/);
assert.match(app, /eventEndDate < eventDate/);
assert.doesNotMatch(html, /id="orderEmployeeName"/);
assert.equal((html.match(/id="orderProjectAssignees"/g) || []).length, 1);
assert.match(html, /id="orderProjectAssignees"[\s\S]*id="orderEventDate"/);
assert.doesNotMatch(html.match(/id="orderProjectAssignees"[^>]*>/)?.[0] || '', /multiple/);
assert.match(app, /const selectedAssignee = document\.getElementById\('orderProjectAssignees'\)\.value/);
assert.match(app, /const assignedPeople = selectedAssignee \? \[selectedAssignee\] : \[\]/);
assert.match(app, /assigneeSelect\.innerHTML = `<option value="">[\s\S]*users\.map\(user =>/);
assert.doesNotMatch(app, /const operationDepartmentIds/);
assert.doesNotMatch(app, /const operationsUsers/);
assert.match(app, /\['QUOTE_PROPOSAL_DESIGN', 'QUOTE_PROPOSAL'\]\.includes\(task\?\.crm_workflow_kind\)/);
assert.match(app, /updateResult\?\.data\?\.status \|\| actualStatus/);
assert.match(app, /max-height:360px|deal-attachment-image/s);
assert.match(css, /\.deal-attachment-item\.deal-attachment-image img/);
assert.match(css, /max-height: 360px/);
assert.match(css, /\.deal-presentation-image-link img[\s\S]*height: clamp\(280px, 42vw, 520px\)/);
assert.match(css, /\.deal-presentation-image-card figcaption/);
assert.match(css, /\.deal-attachment-upload-section\[hidden\]\s*\{\s*display:\s*none;/);
assert.match(css, /\.deal-attachment-upload-row[\s\S]*grid-template-columns: repeat\(2/);
assert.match(css, /\.crm-order-modal/);
assert.match(css, /\.crm-datetime-control:focus-within/);
assert.match(css, /\.crm-request-file-section\[hidden\]\s*\{\s*display:\s*none;/);
assert.match(css, /max-height: calc\(100dvh - 2rem\)/);

assert.match(db, /async startCrmQuoteProposal\(dealId\)/);
assert.match(db, /async fetchPendingCrmDesignTaskApprovals\(\)/);
assert.doesNotMatch(db, /async (?:startDealApproval|finalizeCrmDealApproval|decideDealApproval|decideCrmDesignTaskApproval)\(/);
assert.match(db, /approvals: \[\],\s*designApprovals: \[\]/);
assert.match(db, /async createProjectFromWonDealV2\(orderData, dealId\)/);
assert.match(db, /rpc\('list_crm_deals_secure'\)/);
assert.match(db, /rpc\('change_task_status'/);

assert.match(migration, /CREATE OR REPLACE FUNCTION public\.start_crm_presentation_approval/);
assert.match(migration, /ADD COLUMN IF NOT EXISTS completion_requested_at timestamptz/);
assert.match(migration, /p_request_type = 'QUOTE_PROPOSAL'/);
assert.match(migration, /'CEO'.*'GENERAL_MANAGER'.*'MQ_04'.*'MQ_05'.*'MARKETING_MANAGER'/s);
assert.match(migration, /emp_index = 8/);
assert.match(migration, /crm_workflow_kind.*QUOTE_PROPOSAL_DESIGN/s);
assert.match(migration, /CREATE OR REPLACE FUNCTION public\.decide_crm_design_task_approval/);
assert.match(migration, /NEW\.status := 'Pending Approval'/);
assert.match(migration, /NEW\.crm_workflow_kind = 'QUOTE_PROPOSAL_DESIGN'.*RETURN NEW/s);
assert.match(migration, /UPDATE public\.tasks SET status = 'in_progress'/);
assert.match(migration, /UPDATE public\.crm_deals SET stage = 'NEGOTIATION'/);
assert.match(migration, /always_send\).*true/s);
assert.match(migration, /CREATE OR REPLACE FUNCTION public\.create_project_from_won_deal_v2/);
assert.match(migration, /client_snapshot.*event_location_text.*installation_type.*equipment/s);

assert.match(autoDiscussionMigration, /CREATE OR REPLACE FUNCTION public\.decide_deal_approval/);
assert.match(autoDiscussionMigration, /SET workflow_status = 'APPROVED', stage = 'NEGOTIATION'/);
assert.match(autoDiscussionMigration, /PERFORM public\.create_crm_design_task_for_deal\(v_deal\.id\)/);
assert.match(autoDiscussionMigration, /Repair deals whose approvals were completed/);

assert.match(wonProjectScheduleMigration, /ALTER COLUMN installation_time TYPE timestamp without time zone/);
assert.match(wonProjectScheduleMigration, /ALTER COLUMN uninstallation_time TYPE timestamp without time zone/);
assert.match(wonProjectScheduleMigration, /order_employee_id, event_start_time,[\s\S]*auth\.uid\(\), \(p_order->>'event_start_time'\)::time/);
assert.match(wonProjectScheduleMigration, /installation_time = NULLIF\(p_order->>'installation_time', ''\)::timestamp/);
assert.match(wonProjectScheduleMigration, /client_snapshot = p_order->'client'/);
assert.match(wonProjectScheduleMigration, /Projects can only be assigned to active employees/);
assert.doesNotMatch(wonProjectScheduleMigration, /Projects can only be assigned to Operations employees/);

assert.match(eventEndScheduleMigration, /v_event_end_date := COALESCE\(NULLIF\(p_order->>'event_end_date', ''\)::date, v_event_date\)/);
assert.match(eventEndScheduleMigration, /v_event_end_date < v_event_date/);
assert.match(eventEndScheduleMigration, /\(v_event_date \+ v_event_start_time\) - INTERVAL '2 days'/);
assert.match(eventEndScheduleMigration, /\(v_event_end_date \+ v_event_start_time\) \+ INTERVAL '2 days'/);
assert.match(eventEndScheduleMigration, /event_date, start_date, end_date/);
assert.match(eventEndScheduleMigration, /event_date = v_event_date, start_date = v_event_date, end_date = v_event_end_date/);

assert.match(optionalEquipmentMigration, /v_equipment jsonb/);
assert.match(optionalEquipmentMigration, /jsonb_typeof\(p_order->'equipment'\) = 'array'/);
assert.doesNotMatch(optionalEquipmentMigration, /jsonb_array_length[\s\S]*= 0/);
assert.match(optionalEquipmentMigration, /jsonb_array_elements\(v_equipment\)/);
assert.match(optionalEquipmentMigration, /equipment = v_equipment/);
assert.match(approvalRemovalMigration, /OLD\.stage = 'DISCUSSION' AND NEW\.stage IN \('QUALIFICATION', 'NEGOTIATION'\)/);
assert.match(approvalRemovalMigration, /Deal assignment required/);

console.log('CRM presentation documents, deal-stage transition, and Won order workflow checks passed.');
