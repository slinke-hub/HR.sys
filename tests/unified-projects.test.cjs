const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const app = fs.readFileSync(path.join(__dirname, '../js/app.js'), 'utf8');
function block(start, end) {
    const i = app.indexOf(start);
    const j = app.indexOf(end, i);
    assert(i >= 0 && j > i, start);
    return app.slice(i, j);
}
const source = [
    block('const PROJECT_STATUS_KEYS', 'let projectPortfolioRealtimeChannel'),
    block('function projectText(key)', 'function isOperationsManagerProjectProfile'),
    block('function canViewFullProjectCommandCenter(', 'function projectTodoAssigneeOptions'),
    block('function renderProjectCard(', 'window.closeProjectEditor =')
].join('\n');

function fixture(grants, role = 'MANAGER', search = '', financial = false) {
    const calls = [];
    const projects = [
        { id: 'a', project_name: 'Spring launch', assigned_people: ['viewer'], health: 'AT_RISK', lifecycle_status: 'ACTIVE', progress_percent: 45, budget_amount: 375 },
        { id: 'b', project_name: 'Winter launch', assigned_people: ['owner'], health: 'ON_TRACK', lifecycle_status: 'COMPLETED', progress_percent: 100 }
    ];
    const feed = projects.map((p, i) => ({ ...p, project_id: p.id, event_date: i ? '2030-02-01' : '2030-02-10' }));
    const load = (name, data) => async () => { calls.push(name); return data; };
    const ctx = {
        currentUser: { id: 'viewer' }, currentUserRole: role, currentUserProfile: { role }, viewSessionEpoch: 1,
        document: { documentElement: { lang: 'en' } }, location: { search }, URLSearchParams,
        isTaskAdmin: () => false, isExecutiveAdminProfile: () => false, isOperationsManagerProjectProfile: () => false,
        normalizeAccessValue: x => x || '', hasExplicitPageGrant: key => grants.includes(key),
        ensureBusinessFinancialAccess: load('finance', financial), canCurrentUserUseCRM: load('crm', false),
        t: key => key, escapeHTML: String, openProjectDetail: load('detail'),
        db: {
            fetchProjects: load('projects', projects), fetchAccessibleProjectProfiles: load('profiles', []),
            fetchDepartments: load('departments', []), fetchProjectCommandCenter: load('overview', { success: true, data: feed }),
            fetchProjectAttentionNeeded: load('attention', { success: true, data: feed.slice(0, 1) }),
            fetchProjectUpcomingEvents: load('calendar', { success: true, data: feed.slice() }),
            fetchAssignedProjectTodoContext: load('todo', { success: true, data: [{ project_name: 'Assigned item' }] })
        }, calls
    };
    ctx.window = ctx;
    vm.runInNewContext(source, ctx);
    return ctx;
}

async function check() {
    const both = ['projects', 'project-command-center'];
    const manager = fixture(both, 'MANAGER', '', true);
    const full = await manager.renderProjects();
    assert.equal((full.match(/<h1>/g) || []).length, 1);
    assert.equal((full.match(/data-project-tab=/g) || []).length, 5);
    assert.match(full, /SAR 375/);
    assert.match(full, /openProjectModal/);
    assert.doesNotMatch(full, /handleDeleteProject/);
    assert.match(full.split('data-project-panel="calendar"')[1], /Winter launch[\s\S]*Spring launch/);
    await manager.openProjectCommandProject('a');
    assert.equal(manager.projectCache.a.budget_amount, 375);
    assert(manager.calls.includes('detail'));
    const member = fixture(both, 'EMPLOYEE');
    const scoped = await member.renderProjects();
    assert.match(scoped, /data-project-tab="mine"/);
    assert.doesNotMatch(scoped, /data-project-tab="overview"|SAR 375|openProjectModal|handleDeleteProject/);
    assert(!member.calls.some(name => ['overview', 'attention', 'calendar'].includes(name)));
    const portfolio = fixture(['projects']);
    assert.doesNotMatch(await portfolio.renderProjects(), /data-project-tab="overview"/);
    assert(!portfolio.calls.includes('overview'));
    const command = fixture(['project-command-center']);
    assert.doesNotMatch(await command.renderProjectCommandCenter(), /projectPortfolioGrid|openProjectModal|project-kpi-grid/);
    assert.deepEqual(command.calls, ['overview', 'attention', 'calendar']);
    const none = fixture([]);
    await none.renderProjects();
    await none.renderProjectCommandCenter();
    assert.deepEqual(none.calls, []);
    const todo = fixture(both, 'EMPLOYEE', '?project=b&todo=sample');
    const restricted = await todo.renderProjects();
    assert.match(restricted, /Assigned item/);
    assert.doesNotMatch(restricted, /Spring launch|Winter launch|data-project-tab/);
    assert(!todo.calls.includes('overview'));
    command.db.fetchProjectAttentionNeeded = async () => { throw Error('offline'); };
    const partial = await command.renderProjectCommandCenter();
    assert.match(partial, /operational snapshot is unavailable/);
    assert.match(partial, /Spring launch/);
    const stale = fixture(both);
    const pending = stale.renderProjects();
    stale.viewSessionEpoch++;
    assert.equal(await pending, '');
    assert(!stale.calls.includes('overview'));
    console.log('PASS unified Projects access, data isolation, and legacy navigation');
}
if (require.main === module) check().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { fixture, source };
