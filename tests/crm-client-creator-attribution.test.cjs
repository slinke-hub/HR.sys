/* eslint-env node */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const migration = read('supabase/migrations/20261211130000_crm_client_creator_attribution.sql');
const app = read('js/app.js');
const dashboard = read('src/crm-dashboard.jsx');
const types = read('src/shared/domain-types.ts');
const i18n = read('js/data.js');
const index = read('index.html');
const css = read('src/crm-tailwind.css');
const baseClientServices = read('supabase/migrations/20261207120000_crm_expanded_client_sources.sql');
const secureClientServices = read('supabase/migrations/20260930101000_client_backend_services.sql');

assert.match(migration, /ALTER TABLE public\.crm_clients\s+ADD COLUMN IF NOT EXISTS created_by uuid/);
assert.match(migration, /INSERT INTO public\.crm_clients\([^)]*created_by\)/i);
assert.match(migration, /auth\.uid\(\)\s*\)\s*RETURNING \* INTO v_client/s);
assert.match(migration, /auth\.uid\(\) IS NULL OR NOT public\.can_access_crm\(auth\.uid\(\)\)/);
assert.doesNotMatch(migration, /p_client\s*->>\s*'created_by'/i, 'creator must come from the authenticated actor, never the request DTO');
assert.match(migration, /'created_by_employee', \([\s\S]*?'full_name', profile\.full_name,[\s\S]*?'display_name_ar', profile\.display_name_ar/);
assert.match(migration, /\)\) \|\| jsonb_build_object\('created_by', p_client\.created_by\)/);
assert.doesNotMatch(migration.match(/'created_by_employee',[\s\S]*?\),\s*'assigned_to'/)?.[0] || '', /email|emp_index|'id',\s*profile\.id/i);
assert.match(migration, /CREATE TRIGGER crm_clients_created_by_immutable[\s\S]*?BEFORE UPDATE OF created_by ON public\.crm_clients/);
assert.match(migration, /IF NEW\.created_by IS DISTINCT FROM OLD\.created_by THEN[\s\S]*?RAISE EXCEPTION/);
assert.match(migration, /REVOKE ALL ON FUNCTION public\.create_crm_client_secure\(jsonb\) FROM PUBLIC, anon/);
assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.create_crm_client_secure\(jsonb\) TO authenticated/);

const updateFunction = baseClientServices.match(/CREATE OR REPLACE FUNCTION public\.update_crm_client_secure[\s\S]*?\$\$;/)?.[0] || '';
assert.ok(updateFunction, 'existing secure client update RPC remains present');
assert.doesNotMatch(updateFunction, /created_by/, 'normal client edits cannot rewrite creator attribution');
assert.match(secureClientServices, /REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLE public\.crm_clients FROM authenticated/);

const createHandler = app.match(/window\.handleCreateClient = async \(e\) => \{[\s\S]*?\n\};/)?.[0] || '';
assert.ok(createHandler.includes('db.createClient(data)'), 'web client creation uses the secure RPC façade');
assert.doesNotMatch(createHandler, /created_by\s*:/, 'browser never supplies creator attribution');
assert.match(app, /function renderCrmClientCreatorBadge\(client\)/);
assert.match(app, /window\.formatEmployeeName\?\.\(client\?\.created_by_employee\)/);
assert.match(app, /formattedName\.toLocaleLowerCase\(\) === 'unknown'/);
assert.match(app, /escapeHTML\(label\)/, 'creator display is HTML escaped');
assert.match(app, /hasRecordedAttribution && !client\.created_by/);
assert.match(app, /Object\.prototype\.hasOwnProperty\.call\(client \|\| \{\}, 'created_by'\)/);
assert.match(app, /clientsById\.get\(String\(deal\.client_id \|\| ''\)\)/);
assert.match(app, /created_by_employee: client\.created_by_employee/);
assert.match(app, /creatorAttribution\.innerHTML = renderCrmClientCreatorBadge\(client\)/);
assert.match(app, /clientForAttribution = \(window\.pendingCrmDashboardPayload\?\.clients \|\| \[\]\)/);
assert.match(app, /renderCrmClientCreatorBadge\(clientForAttribution\)/);
assert.match(dashboard, /function ClientCreatorBadge\(\{ client, lang \}\)/);
assert.match(dashboard, /text\.addedBy/);
assert.match(dashboard, /text\.legacyClient/);
assert.match(dashboard, /text\.unknownCreator/);
assert.match(dashboard, /<ClientCreatorBadge client=\{deal\.crm_clients\} lang=\{lang\} \/>/);
assert.match(types, /created_by\?: string \| null/);
assert.match(types, /created_by_employee\?: CrmClientCreatorDto \| null/);
assert.match(i18n, /crm_added_by: "Added by"[\s\S]*crm_legacy_client: "Legacy client"[\s\S]*crm_unknown_creator: "Unknown creator"/);
assert.match(i18n, /crm_added_by: "أُضيف بواسطة"[\s\S]*crm_legacy_client: "عميل قديم"[\s\S]*crm_unknown_creator: "المنشئ غير معروف"/);
assert.match(index, /id="crmClientCreatorAttribution"/);
assert.ok(Number(index.match(/crm-dashboard\.bundle\.js\?v=(\d+)/)?.[1]) >= 2026121101);
assert.ok(Number(index.match(/js\/app\.js\?v=(\d+)/)?.[1]) >= 2026121216);
assert.match(read('src/crm-v2/index.jsx'), /<ClientCreatorBadge client=\{deal\.crm_clients\} lang=\{lang\} \/>/);
assert.match(css, /\.crm-client-creator-tag[\s\S]*?background: linear-gradient/);
assert.doesNotMatch(css.match(/\.crm-client-creator-tag\s*\{[^}]*\}/)?.[0] || '', /animation|transition/);

console.log('CRM client creator attribution security, DTO, and web rendering checks passed.');
