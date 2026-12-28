const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const html = read('index.html');
const app = read('js/app.js');
const layout = read('css/layout.css');
const variables = read('css/variables.css');
const serviceWorker = read('sw.js');

assert.match(html, /id="appNavigationToggle"[^>]+onclick="window\.openMobileNavigation\(this\)"[^>]+aria-controls="appNavigationDrawerOverlay"/, 'Header hamburger controls the dedicated shared drawer and supplies its focus-restoration target');
assert.ok(html.indexOf('id="appNavigationToggle"') < html.indexOf('class="header-logo"'), 'Hamburger is adjacent before the logo in the leading header group');
assert.doesNotMatch(html, /<nav class="header-navigation"/, 'The duplicated horizontal module row is removed');
assert.match(html, /id="mobileMoreNav"[^>]+onclick="window\.openMobileNavigation\(this\)"/, 'Mobile More opens the same drawer and supplies its focus-restoration target');
assert.ok(Number(html.match(/js\/app\.js\?v=(\d+)/)?.[1]) >= 2026121401, 'Version includes navigation search');
assert.ok(Number(html.match(/css\/layout\.css\?v=(\d+)/)?.[1]) >= 2026121401, 'Version includes navigation search styles');
assert.ok(Number(html.match(/css\/components\.css\?v=(\d+)/)?.[1]) >= 2026110401, 'Retain the component header override');

assert.match(app, /window\.openMobileNavigation\s*=\s*async function/, 'One shared permission-filtered drawer opener exists');
assert.match(app, /\.sidebar-nav > \.nav-item\[data-view\]/, 'Drawer entries come from the existing permission-managed navigation source');
assert.match(app, /item\.style\.display !== 'none' && !item\.hidden/, 'Existing hidden-navigation rules remain respected');
assert.match(app, /canCurrentUserAccessView\(item\.dataset\.view\)/, 'Each candidate is checked with existing route access rules');
assert.match(app, /class="app-navigation-drawer" role="dialog" aria-modal="true" aria-labelledby="navigation-drawer-title"/, 'Dedicated drawer is modal and labelled accessibly');
assert.match(app, /class="navigation-drawer-backdrop" data-drawer-close/, 'Backdrop has the shared close affordance');
assert.match(app, /event\.target\.closest\('\[data-drawer-close\]'\)/, 'Backdrop and close button both close the drawer');
assert.match(app, /event\.key === 'Escape'/, 'Escape closes the drawer');
assert.match(app, /event\.key !== 'Tab'/, 'Drawer traps keyboard focus');
assert.match(app, /app\.inert = true/, 'Background interaction is disabled while drawer is open');
assert.match(app, /app\.inert = false/, 'Background interaction is restored when drawer closes');
assert.match(app, /window\.navigationDrawerOpener = activeOpener/, 'Opening control is retained for focus restoration');
assert.match(app, /opener\.focus\(\)/, 'Focus returns to the hamburger/More opener');
assert.match(app, /window\.closeMobileNavigation\(\{ restoreFocus: false \}\)/, 'Successful route navigation closes without stealing focus');
assert.match(app, /item\.getAttribute\('data-view'\)[\s\S]*?if \(!destination\) return/, 'Non-route More control cannot trigger a dashboard navigation');
assert.match(app, /localized\('Workspace', 'مساحة العمل'\)/, 'Workspace group labels are localized English/Arabic');
assert.match(app, /localized\('People & HR', 'الأفراد والموارد البشرية'\)/, 'People group labels are localized English/Arabic');
assert.match(app, /localized\('Business', 'الأعمال'\)/, 'Business group labels are localized English/Arabic');
assert.match(app, /filter\(group => group\.items\.length\)/, 'Empty navigation groups are omitted');
assert.match(app, /views: new Set\(\['dashboard', 'my-day', 'tasks', 'projects'/, 'Projects remains in Workspace navigation');
assert.match(app, /key: 'people-hr',[^\n]*views: new Set\(\['time', 'requests'/, 'People & HR contains time and requests without misplacing Contracts');
// Membership is independent of the ordering of destinations in the drawer.
const navigationGroups = [...app.matchAll(/key: '([^']+)',[^\n]*?views: new Set\(\[([^\]]+)\]\)/g)];
for (const route of ['warehouse', 'employees', 'clients', 'crm', 'documents', 'approvals']) {
  const owners = navigationGroups.filter(([, , views]) => views.includes(`'${route}'`));
  assert.deepEqual(owners.map(([, key]) => key), ['business'], `${route} belongs only to Business`);
}
assert.match(html, /data-view="employees"[^>]*>[^\n]*data-i18n="nav_people_contracts"/);
assert.match(app, /navigation-drawer-brand-logo-light[\s\S]*navigation-drawer-brand-logo-dark/, 'Drawer header includes the approved light/dark brand assets');
assert.match(app, /navigation-drawer-item\$\{active \? ' active' : ''\}/, 'Current route receives selected styling');
assert.match(app, /const active = currentView === item\.dataset\.view/, 'Active route is calculated from the current view');
assert.doesNotMatch(app.slice(app.indexOf('window.openMobileNavigation ='), app.indexOf('window.updateNavigationControlLabels')), /mobile-navigation-sheet|mobile-navigation-panel|mobile-navigation-grid/, 'Active drawer path no longer creates the legacy More sheet');
assert.match(app, /hasParentRoute = viewId !== 'login' && hasHierarchicalProjectRoute/, 'Back is shown only for a hierarchical Project detail route, not root-level view history');
assert.match(app, /sw\.js\?v=2026100801/, 'Service worker registration forces an update check');
assert.ok(Number(serviceWorker.match(/muqam-hr-mobile-v(\d+)/)?.[1]) >= 268, 'New service-worker cache retires stale shell/app bundles');

assert.match(layout, /\.app-navigation-drawer\s*\{[\s\S]*?position: fixed;[\s\S]*?top: 0;[\s\S]*?bottom: 0;[\s\S]*?inset-inline-start: auto;[\s\S]*?inset-inline-end: 0;[\s\S]*?width: 320px;[\s\S]*?height: 100dvh;[\s\S]*?transform: translateX\(calc\(100% \+ 1px\)\)/, 'Drawer attaches to header brand/hamburger inline-end with matching LTR entry direction');
assert.match(layout, /@media \(max-width: 767px\)[\s\S]*?\.app-navigation-drawer \{ width: min\(86vw, 340px\); \}/, 'Mobile drawer uses the specified viewport-relative width');
assert.match(layout, /html\[dir="rtl"\] \.app-navigation-drawer\s*\{\s*transform: translateX\(calc\(-100% - 1px\)\);\s*\}/, 'RTL drawer enters from the left edge, matching the header hamburger');
assert.match(layout, /\.navigation-drawer-item\s*\{[\s\S]*?display: flex;[\s\S]*?min-height: 46px/, 'Drawer navigation is a vertical row list, not a tile grid');
assert.match(layout, /\.navigation-drawer-brand img[\s\S]*?max-height: 36px/, 'Drawer brand mark has compact, bounded sizing');
assert.match(layout, /\.header-logo \.app-logo \{ max-height: 52px/, 'Desktop logo size is visibly increased without setting a fixed width');
assert.match(layout, /\.header-logo \.app-logo \{ max-height: 44px/, 'Mobile logo remains within the approved visual size');
assert.match(layout, /\.header-logo \.app-logo \{[^}]*width: auto;[^}]*max-width:/, 'Logo keeps its native aspect ratio and is not cropped');
assert.match(layout, /\.app-navigation-drawer-overlay\s*\{[\s\S]*?position: fixed;[\s\S]*?inset: 0;/, 'Dedicated drawer overlay spans the viewport');
assert.match(layout, /\.app-navigation-drawer-overlay\.is-open \.app-navigation-drawer \{ transform: translateX\(0\); \}/, 'Open drawer settles without an opposite-edge flash');
// Inspect the final cascade rule rather than accepting superseded glass rules.
function lastRule(source, selector) {
  assert.match(selector, /^\.[a-z-]+$/, 'Only simple class selectors are accepted');
  const escaped = selector.replaceAll('.', String.fromCharCode(92) + '.');
  const matches = [...source.matchAll(new RegExp(escaped + '\\s*\{([^}]+)\}', 'g'))];
  assert.ok(matches.length, 'Missing presentation rule for ' + selector);
  return matches.at(-1)[1];
}
const finalDrawer = lastRule(layout, '.app-navigation-drawer');
assert.match(finalDrawer, /background:\s*var\(--nav-bg\)/, 'UI-01 drawer uses its semantic opaque surface');
assert.match(finalDrawer, /(?:^|[;\n])\s*backdrop-filter:\s*none\s*;/, 'UI-01 intentionally removes glass blur');
assert.match(finalDrawer, /-webkit-backdrop-filter:\s*none\s*;/, 'WebKit uses the same opaque presentation');
assert.match(finalDrawer, /border-start-start-radius:\s*var\(--radius-lg\)/, 'Drawer radius follows the shared surface token');
assert.match(finalDrawer, /border-end-start-radius:\s*var\(--radius-lg\)/, 'Both drawer corners follow the same token');
const lightTokens = variables.match(/:root\s*\{([\s\S]*?)\n\}/)?.[1];
const darkTokens = variables.match(/\[data-theme="dark"\]\s*\{([\s\S]*?)\n\}/)?.[1];
assert.ok(lightTokens && darkTokens, 'Both theme definitions remain present');
assert.match(lightTokens, /--nav-bg:\s*#FFFFFF;/i, 'Light drawer remains an opaque light surface');
assert.match(lightTokens, /--nav-drawer-glass:\s*#FFFFFF;/i, 'Legacy alias must not restore translucency');
assert.match(darkTokens, /--nav-bg:\s*#1E293B;/i, 'Dark drawer uses the slate surface token');
assert.match(darkTokens, /--nav-drawer-glass:\s*#1E293B;/i, 'Dark legacy alias matches the slate drawer surface');
assert.match(lastRule(layout, '.navigation-drawer-item'), /min-height:\s*48px;/,
  'Drawer rows retain generous 48px targets under the UI-01 spacing scale');
assert.match(layout, /prefers-reduced-motion: reduce/, 'Motion respects reduced-motion preference');
assert.match(layout, /\.sidebar-nav > \.nav-item\[data-view="dashboard"\][\s\S]*?#mobileMoreNav\s*\{\s*display: flex !important;/, 'Existing mobile bottom-nav destinations remain preserved');
assert.match(layout, /\.navigation-drawer-item\.active::before[\s\S]*?inset-inline-start/, 'Selected state uses a semantic logical-edge indicator');
assert.match(layout, /navigation-drawer-item\.active > svg[\s\S]*?var\(--brand-primary\)/, 'Selected route icon uses the brand accent');

const components = read('css/components.css');
assert.match(components, /@media \(min-width: 901px\)[\s\S]*?\.topbar\s*\{\s*display: flex !important;\s*justify-content: space-between;/,
  'Late component styles preserve the two-group flex header instead of restoring a centered grid');
assert.doesNotMatch(components, /\.topbar\s*\{[^}]*display:\s*grid\s*!important;/,
  'No later important three-column grid can recenter header groups');

console.log('Stage D.1 navigation drawer checks passed.');
