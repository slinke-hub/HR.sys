const fs = require('node:fs');
const path = require('node:path');
// Serve the real shell entirely in memory. No external scripts, sessions or HR records.
const root = path.resolve(__dirname, '..');
const origin = 'http://navigation.test';
const contentTypes = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg' };
const riyadhDate = fs.readFileSync(path.join(root, 'js/db.js'), 'utf8').match(/function getRiyadhDateISO\([\s\S]*?\n\}/)[0];
const database = `${riyadhDate}\nconst db = {
    getSession: async () => ({ data: { session: null } }),
    onAuthStateChange: callback => { window.sessionChanged = callback; },
    fetchSystemTranslations: async () => [],
    fetchUserPermissions: async () => ['dashboard', 'requests', 'documents', 'time', 'projects'],
    fetchAllRolePermissions: async () => [{role:'EMPLOYEE', allowed_pages:['tasks']}],
    fetchDocuments: async () => [],
    fetchDocumentRegister: async () => []
};`;

async function loadShell(page,assets=root) {
    await page.setRequestInterception(true);
    page.on('request', request => {
        const url = new URL(request.url());
        if (url.origin !== origin) return request.abort();
        const file = url.pathname === '/' ? '/index.html' : url.pathname;
        const contentType = contentTypes[path.extname(file)];
        if (!contentType) return request.abort();
        if (file === '/js/db.js') return request.respond({ contentType, body: database });
        if (file === '/runtime-config.js') return request.respond({ contentType, body: '' });
        if (!/^\/(index\.html$|js\/|css\/|images\/)/.test(file)) return request.abort();
        const body = fs.readFileSync(path.join(assets, file));
        return request.respond({ contentType: contentType + '; charset=utf-8', body });
    });
    await page.goto(origin);
    await page.waitForSelector('body.login-screen #email');
}
module.exports = { root, loadShell };
