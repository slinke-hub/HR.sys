// Vercel stamps the finished shell after all web-only bundles are generated.
const CACHE_NAME = 'muqam-hr-mobile-v307';
const WEB_RELEASE = '';
const WEB_ASSETS = {};
const APP_SHELL = [
  '/', '/index.html', '/manifest.json', '/offline.html',
  '/css/attendance.css', '/js/attendance.js',
  '/css/leave.css', '/js/leave.js',
  '/css/payroll.css',
  '/css/documents.css', '/js/documents.js',
  '/css/performance.css', '/js/performance.js',
  '/css/recruitment.css', '/js/recruitment.js',
  '/css/assistant.css', '/js/assistant-topics.js', '/js/assistant-help.js', '/js/assistant.js',
  '/css/workspace.css', '/js/inbox.js',
  '/css/task-reports.css', '/js/task-follow-up.js', '/js/task-reports.js',
  '/css/variables.css', '/css/layout.css', '/css/components.css', '/css/hr-suite-beta.css', '/css/android.css', '/css/crm-tailwind.css', '/css/people.css',
  '/js/DragDropTouch.js', '/js/data.js', '/js/db.js', '/js/shared-services.js', '/js/contract.js', '/js/payroll.js', '/js/hr-suite-beta.js', '/js/enterprise-beta.js', '/js/crm-dashboard.bundle.js', '/js/app.js',
  '/js/vendor/lucide.min.js', '/js/vendor/supabase.js', '/js/vendor/chart.umd.min.js', '/js/vendor/xlsx.full.min.js', '/js/vendor/tesseract/tesseract.min.js', '/js/document-ocr.js',
  '/images/logo.png', '/images/logo-dark.png', '/images/login-logo-light.jpg', '/images/favicon.png?v=1'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const files = new Set([...APP_SHELL.map(path => WEB_ASSETS[path] || path), ...Object.values(WEB_ASSETS)]);
    await cache.addAll([...files].map(path => new Request(path, { cache: 'reload' })));
    if (WEB_RELEASE) {
      const page = await cache.match('/index.html');
      if (!page || !(await page.text()).includes('name="hr-release" content="' + WEB_RELEASE + '"')) {
        throw Error('Deployment changed during installation');
      }
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(names => Promise.all(names.filter(name => name.startsWith('muqam-hr-mobile-v') && name !== CACHE_NAME)
        .map(name => caches.delete(name))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
  if (event.data?.type === 'HR_RELEASE') event.ports[0]?.postMessage(WEB_RELEASE);
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  // Never store association metadata or task redirects as the offline app shell.
  if (url.pathname === '/release.json' || url.pathname === '/sw.js' || url.pathname.startsWith('/api/') ||
      url.pathname === '/.well-known/assetlinks.json' ||
      url.pathname === '/.well-known/apple-app-site-association' ||
      url.pathname.startsWith('/tasks/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request, { cache: 'no-store' }).catch(async () => {
        const cache = await caches.open(CACHE_NAME);
        return (await cache.match('/index.html')) || cache.match('/offline.html');
      })
    );
    return;
  }

  // Versioned application assets are served from cache immediately and
  // refreshed in the background. Exact query-string matches are preferred so
  // a newly deployed bundle never receives an older version by accident.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) {
      // The URL includes the asset's content fingerprint. Never overwrite it
      // with the bytes from a later deployment at the same underlying path.
      if (WEB_ASSETS[url.pathname] === url.pathname + url.search) return cached;
      fetch(request, { cache: 'no-store' }).then(response => {
        if (response.ok && response.type !== 'opaque') cache.put(request, response);
      }).catch(() => {});
      return cached;
    }
    try {
      const response = await fetch(request);
      if (response.ok && response.type !== 'opaque') cache.put(request, response.clone());
      return response;
    } catch (error) {
      const fallback = await cache.match(request, { ignoreSearch: true });
      if (fallback) return fallback;
      throw error;
    }
  })());
});

self.addEventListener('push', event => {
  let payload = { title: 'MUQAM HR', body: 'You have a new update.', url: '/?view=notifications' };
  try {
    if (event.data) payload = { ...payload, ...event.data.json() };
  } catch (_error) {
    payload.body = event.data?.text() || payload.body;
  }
  event.waitUntil(self.registration.showNotification(payload.title, {
    body: payload.body,
    icon: '/images/logo.png',
    badge: '/images/logo.png',
    tag: payload.tag || 'muqam-hr-update',
    renotify: true,
    data: { url: payload.url || '/?view=notifications' }
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const targetUrl = new URL(event.notification.data?.url || '/?view=notifications', self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = windows.find(client => new URL(client.url).origin === self.location.origin);
    if (existing) {
      await existing.navigate(targetUrl);
      return existing.focus();
    }
    return self.clients.openWindow(targetUrl);
  })());
});
