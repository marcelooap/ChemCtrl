/* ChemCtrl Service Worker — versão gerada no build */

const CACHE_VERSION = 'chemctrl-5bcf578';
const APP_VERSION = '1.00.24';

function isScriptPath(pathname) {
  return /\.(?:js|mjs)$/i.test(pathname);
}

function isStylePath(pathname) {
  return /\.css$/i.test(pathname);
}

function contentTypeMatchesAsset(pathname, contentType) {
  const type = String(contentType || '').toLowerCase();
  if (isScriptPath(pathname)) {
    return type.includes('javascript') || type.includes('ecmascript');
  }
  if (isStylePath(pathname)) {
    return type.includes('css');
  }
  return true;
}

function isCacheableAssetResponse(pathname, response) {
  if (!response || !response.ok) return false;
  return contentTypeMatchesAsset(pathname, response.headers.get('content-type'));
}

async function respondWithStaticAsset(request, url) {
  try {
    const response = await fetch(request);
    // Rewrite SPA pode devolver index.html (200, text/html) para chunk ausente.
    // Isso quebra o import dinâmico e, se cacheado, perpetua o erro.
    if ((isScriptPath(url.pathname) || isStylePath(url.pathname)) &&
        !contentTypeMatchesAsset(url.pathname, response.headers.get('content-type'))) {
      return new Response('Not found', {
        status: 404,
        statusText: 'Not Found',
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }
    if (isCacheableAssetResponse(url.pathname, response)) {
      const clone = response.clone();
      caches.open(CACHE_VERSION).then((cache) => cache.put(request, clone));
    }
    return response;
  } catch {
    const cached = await caches.match(request);
    if (cached && isCacheableAssetResponse(url.pathname, cached)) {
      return cached;
    }
    return new Response('Not found', {
      status: 404,
      statusText: 'Not Found',
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}

// ── Install: cache shell assets ───────────────────────────────────────────────
self.addEventListener('install', (event) => {
  // Skip waiting immediately so the new SW becomes active as soon as possible
  // when the user clicks "Atualizar agora" (which sends SKIP_WAITING).
  // We do NOT auto-skipWaiting here to give the UI time to show the prompt.
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) =>
      cache.addAll([
        '/',
        '/manifest.json',
        '/favicon.ico',
        '/icons/favicon-32x32.png',
        '/icons/apple-touch-icon.png',
        '/icons/icon-192x192.png',
        '/icons/icon-192x192-maskable.png',
        '/icons/icon-512x512.png',
        '/icons/icon-512x512-maskable.png',
      ])
    ).catch(() => {})
  );
});

// ── Activate: remove old caches ───────────────────────────────────────────────
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CACHE_VERSION)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

// ── Message: handle SKIP_WAITING from the app ─────────────────────────────────
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// ── Fetch: network-first strategy ────────────────────────────────────────────
// Always try network first; only fall back to cache for navigation requests.
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Vercel Functions: nunca interceptar nem cachear /api/*.
  if (
    url.origin === self.location.origin &&
    (url.pathname === '/api' || url.pathname.startsWith('/api/'))
  ) {
    return;
  }

  // Only handle GET requests
  if (request.method !== 'GET') return;

  // For navigation (HTML pages) use network-first, fallback to cache
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          // Nunca guardar HTML de erro: serviria um index.html inválido depois.
          if (response.ok) {
            const clone = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // For everything else: network-first, no caching of API calls
  // (Supabase / external API requests bypass SW)
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/rest/') ||
    url.pathname.startsWith('/auth/')
  ) {
    return; // let browser handle it normally
  }

  // Vite dev server source modules (/src/) must NEVER be cached — they change on every HMR
  if (url.pathname.startsWith('/src/') || url.pathname.startsWith('/@') || url.pathname.startsWith('/node_modules/')) {
    return; // let browser handle it normally (always fresh from Vite dev server)
  }

  // Production static assets: network-first (hashed filenames from Vite)
  if (
    url.pathname.startsWith('/assets/') ||
    url.pathname.endsWith('.png') ||
    url.pathname.endsWith('.ico') ||
    url.pathname.endsWith('.svg') ||
    url.pathname.endsWith('.webmanifest') ||
    (url.pathname.endsWith('.json') && url.pathname.includes('manifest'))
  ) {
    event.respondWith(respondWithStaticAsset(request, url));
  }
});
