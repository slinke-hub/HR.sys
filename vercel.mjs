const connectSources = 'https://bbbetcdioiaozdjkvwxu.supabase.co wss://bbbetcdioiaozdjkvwxu.supabase.co https://bbbetcdioiaozdjkvwxu.storage.supabase.co https://jcfyyxsuspukcmybyhjj.supabase.co wss://jcfyyxsuspukcmybyhjj.supabase.co https://jcfyyxsuspukcmybyhjj.storage.supabase.co https://api.rss2json.com';

const securityHeaders = {
  'Content-Security-Policy': `default-src 'self'; base-uri 'self'; object-src 'none'; form-action 'self'; frame-ancestors 'none'; frame-src 'self' blob: https://vercel.live; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://vercel.live; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:; connect-src 'self' ${connectSources}; worker-src 'self' blob:; manifest-src 'self'; upgrade-insecure-requests`,
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(self), geolocation=(self), microphone=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Origin-Agent-Cluster': '?1',
  'X-Permitted-Cross-Domain-Policies': 'none',
};

export const config = {
  buildCommand: 'node scripts/build-vercel.mjs',
  outputDirectory: 'www-vercel',
  routes: [
    // Public task links fall back to the existing authenticated web route.
    // Only a task UUID may be interpolated into the same-origin redirect.
    {
      src: '^/tasks/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$',
      headers: { ...securityHeaders, Location: '/?view=tasks&task=$1', 'Cache-Control': 'no-store' },
      status: 307,
    },
    {
      src: '/(.*)',
      headers: securityHeaders,
      continue: true,
    },
    {
      src: '^/\\.well-known/(assetlinks\\.json|apple-app-site-association)$',
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      continue: true,
    },
    {
      src: '^/tm2/(.*)$',
      headers: { 'Cache-Control': 'no-store' },
      continue: true,
    },
    {
      src: '/sw.js',
      headers: { 'Cache-Control': 'no-cache, no-store, must-revalidate' },
      continue: true,
    },
    {
      src: '^/(index\\.html|release\\.json)?$',
      headers: { 'Cache-Control': 'no-cache, no-store, must-revalidate' },
      continue: true,
    },
  ],
};
