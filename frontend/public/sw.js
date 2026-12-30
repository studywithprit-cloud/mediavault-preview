const CACHE_NAME = "mediavault-shell-v1";
const SHELL_PATHS = ["/", "/stats.html", "/login.html", "/register.html", "/favicon.svg", "/poster-fallback.svg"];

async function cacheResource(cache, path, visited, depth = 0) {
  if (depth > 8) return;
  const url = new URL(path, self.location.origin);
  if (url.origin !== self.location.origin || visited.has(url.href)) return;
  visited.add(url.href);

  let response;
  try {
    response = await fetch(url.href, { cache: "reload" });
    if (!response.ok) return;
    await cache.put(url.href, response.clone());
  } catch {
    return;
  }

  const contentType = response.headers.get("content-type") || "";
  if (!/html|javascript|ecmascript|css/i.test(contentType)) return;
  const source = await response.text();
  const references = [];
  if (/html/i.test(contentType)) {
    for (const match of source.matchAll(/(?:src|href)=["']([^"']+)["']/gi)) references.push(match[1]);
  } else if (/css/i.test(contentType)) {
    for (const match of source.matchAll(/url\(["']?([^"')]+)["']?\)/gi)) references.push(match[1]);
  } else {
    for (const match of source.matchAll(/(?:from|import)\s*(?:\(\s*)?["']([^"']+)["']/g)) references.push(match[1]);
  }

  await Promise.all(references.map((reference) => {
    try {
      const dependency = new URL(reference, url);
      return dependency.origin === self.location.origin
        ? cacheResource(cache, dependency.href, visited, depth + 1)
        : Promise.resolve();
    } catch {
      return Promise.resolve();
    }
  }));
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const visited = new Set();
    await Promise.all(SHELL_PATHS.map((path) => cacheResource(cache, path, visited)));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((key) => key.startsWith("mediavault-shell-") && key !== CACHE_NAME)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request, response.clone());
        }
        return response;
      } catch {
        return (await caches.match(request, { ignoreSearch: true })) ||
          (await caches.match(url.pathname)) ||
          (await caches.match("/index.html")) ||
          new Response("MediaVault is not available offline yet. Open it once while connected, then try again.", {
            status: 503,
            headers: { "Content-Type": "text/plain; charset=utf-8" }
          });
      }
    })());
    return;
  }

  if (!url.pathname.startsWith("/assets/") && !/\.(?:svg|png|webp|jpe?g|woff2?)$/i.test(url.pathname)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok) event.waitUntil(cache.put(request, response.clone()));
    return response;
  })());
});
