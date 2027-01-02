/**
 * MedArt service worker — plain JS, served statically from /public at the
 * origin root (/sw.js), which is required: a service worker's scope is
 * limited to the directory it's served from, and it must cover the whole
 * app. Registered for every visitor by components/pwa/ServiceWorkerRegistration.tsx
 * (and by Web Push's lib/push/subscribe.ts).
 *
 * Deliberately does NOT use next-pwa or any bundler: a plain file is simpler
 * and more auditable than a build-tool-generated one.
 *
 * What it does — and what it deliberately does not (product order
 * 2026-12-16: fast and dependable on every network of Algeria, in the
 * browser and as the installed app):
 *
 *  - Pages always come from the network. This app deploys often, and a page
 *    kept here would point at code that no longer exists, so no HTML is ever
 *    cached. Navigation preload starts that request while this worker wakes
 *    up, so passing through here costs no time. Only when the network fails
 *    — offline, or still nothing after NAVIGATION_TIMEOUT_MS — the answer is
 *    /offline.html: a light page that says so, opens the lessons kept on this
 *    phone (lib/offline-lessons.ts) and comes back by itself the moment the
 *    connection does (instead of the browser's dinosaur, or an endless white
 *    screen in the installed app).
 *
 *  - The build's own files (/_next/static/…: scripts, styles, fonts) carry a
 *    hash of their content in their name and never change: once fetched they
 *    are kept here (only whole, successful answers) and served from the phone
 *    itself, without a round trip, on the next visits too — the HTTP cache of
 *    a phone short on storage forgets them much sooner, and after a deploy only
 *    the files that really changed are downloaded again. A tab still open on an
 *    older build also keeps the files it already used.
 *
 *  - Everything else — API calls, Supabase, uploads, the Copilot's streams,
 *    media, other sites — is left to the browser exactly as if this worker
 *    did not exist. Where the browser supports static routes (Chrome 123+),
 *    those requests do not even wake this worker up.
 */

/** Bump SHELL_VERSION when public/offline.html changes (the new page is then fetched at install). */
const SHELL_VERSION = 3;
const SHELL_CACHE = `medart-shell-v${SHELL_VERSION}`;
const STATIC_CACHE = "medart-static-v1";
const KEPT_CACHES = [SHELL_CACHE, STATIC_CACHE];
const OFFLINE_URL = "/offline.html";
/** A page with no answer at all after this long is shown as offline (it retries by itself). API and auth URLs wait as long as they take. */
const NAVIGATION_TIMEOUT_MS = 25000;
/** After a page ran out of time, the next ones are given twice as long (up to this), so a slow server is never cut off for good. */
const NAVIGATION_TIMEOUT_MAX_MS = 100000;
/** The build files kept (a visit uses about a hundred; older builds' go first). */
const MAX_STATIC_ENTRIES = 400;

/** The offline page, should the copy kept at install be missing (storage cleared, or offline at install). */
const OFFLINE_FALLBACK_HTML =
  '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  "<title>MedArt — Hors ligne</title></head>" +
  '<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;background:#f8fafc;color:#0f172a;text-align:center;padding:24px">' +
  "<div><p style=\"font-size:20px;font-weight:600;margin:0 0 8px\">Pas de connexion</p>" +
  '<p dir="rtl" lang="ar" style="margin:0 0 20px">لا يوجد اتصال بالإنترنت</p>' +
  '<button onclick="location.reload()" style="font:inherit;font-weight:600;color:#fff;background:#0284c7;border:0;border-radius:999px;padding:12px 22px">Réessayer · إعادة المحاولة</button></div>' +
  "<script>addEventListener('online',function(){location.reload()});setInterval(function(){if(navigator.onLine)location.reload()},15000)</script>" +
  "</body></html>";

async function cacheOfflinePage() {
  const response = await fetch(OFFLINE_URL, { cache: "reload" });
  const type = response.headers.get("content-type") || "";
  // Only the page itself: never a redirect or an error in its place.
  if (!response.ok || response.redirected || type.indexOf("text/html") === -1) return false;
  const cache = await caches.open(SHELL_CACHE);
  await cache.put(OFFLINE_URL, response);
  return true;
}

let offlinePageChecked = false;

/** Once per worker life, after a page loaded fine: the offline page is kept (it could not be fetched at install). */
async function ensureOfflinePage() {
  if (offlinePageChecked) return;
  offlinePageChecked = true;
  try {
    const cache = await caches.open(SHELL_CACHE);
    if (!(await cache.match(OFFLINE_URL))) await cacheOfflinePage();
  } catch (error) {
    // Storage unavailable: the inline page stands in.
  }
}

async function offlineResponse() {
  try {
    const cache = await caches.open(SHELL_CACHE);
    const page = await cache.match(OFFLINE_URL);
    if (page) return page;
  } catch (error) {
    // Storage unavailable: the inline page below.
  }
  return new Response(OFFLINE_FALLBACK_HTML, {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  });
}

let putsSinceTrim = 0;

async function trimStaticCache() {
  const cache = await caches.open(STATIC_CACHE);
  const keys = await cache.keys();
  // Oldest first (kept in the order they were added).
  for (let k = 0; k < keys.length - MAX_STATIC_ENTRIES; k += 1) await cache.delete(keys[k]);
}

self.addEventListener("install", (event) => {
  // Static routes (where supported): pages and the build's files come here;
  // anything else goes straight to the network while this worker sleeps.
  // A browser that refuses them just sends everything through the fetch
  // handler below, which leaves those requests alone anyway.
  try {
    if (typeof event.addRoutes === "function") {
      event.waitUntil(
        event
          .addRoutes([
            { condition: { requestMode: "navigate" }, source: "fetch-event" },
            { condition: { urlPattern: "/_next/static/*", runningStatus: "running" }, source: "fetch-event" },
            { condition: { runningStatus: "not-running" }, source: "network" },
          ])
          .catch(() => undefined)
      );
    }
  } catch (error) {
    // Not supported in this form: every request reaches the fetch handler.
  }
  event.waitUntil(
    cacheOfflinePage()
      .catch(() => false)
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const names = await caches.keys();
        await Promise.all(names.filter((name) => name.indexOf("medart-") === 0 && KEPT_CACHES.indexOf(name) === -1).map((name) => caches.delete(name)));
      } catch (error) {
        // Storage unavailable: nothing to clean.
      }
      try {
        if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
      } catch (error) {
        // No navigation preload here: pages are fetched by the handler instead.
      }
      await self.clients.claim();
    })()
  );
});

/** The page from the network: the request navigation preload already started, else a fetch. */
async function pageFromNetwork(event) {
  try {
    const preloaded = await event.preloadResponse;
    if (preloaded) return preloaded;
  } catch (error) {
    // The preload failed: one plain try below (the connection may be back).
  }
  return fetch(event.request);
}

/**
 * How long a page may take before the offline page stands in. It doubles after
 * each time-out and is back to NAVIGATION_TIMEOUT_MS once a page arrives: when
 * the offline page's own check finds the network up again and reloads, a server
 * slower than the limit still gets to answer, instead of the student going round
 * between the two forever.
 */
let navigationTimeoutMs = NAVIGATION_TIMEOUT_MS;

async function handleNavigation(event, url) {
  const waitsAsLongAsNeeded = url.pathname.indexOf("/api/") === 0 || url.pathname.indexOf("/auth/") === 0;
  let timer;
  let timedOut = false;
  try {
    const network = pageFromNetwork(event);
    const response = waitsAsLongAsNeeded
      ? await network
      : await Promise.race([
          network,
          new Promise((_, reject) => {
            timer = setTimeout(() => {
              timedOut = true;
              reject(new Error("navigation timeout"));
            }, navigationTimeoutMs);
          }),
        ]);
    navigationTimeoutMs = NAVIGATION_TIMEOUT_MS;
    event.waitUntil(ensureOfflinePage());
    return response;
  } catch (error) {
    if (timedOut) navigationTimeoutMs = Math.min(navigationTimeoutMs * 2, NAVIGATION_TIMEOUT_MAX_MS);
    return offlineResponse();
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * A build file named after its content (a production build's chunks, styles
 * and fonts carry a 16-hex hash): never changes, safe to keep. A development
 * server's files (no hash, hot updates) are never kept.
 */
function isHashedBuildFile(pathname) {
  return pathname.indexOf("/_next/static/") === 0 && /[0-9a-f]{16}/.test(pathname) && !/hot-update|\/webpack\/|\/development\//.test(pathname);
}

async function handleBuildFile(event) {
  const request = event.request;
  let cache = null;
  try {
    cache = await caches.open(STATIC_CACHE);
    // ignoreSearch: Vercel adds ?dpl=<deployment> to these URLs, new at every deploy, while the
    // file named by its content hash is the same — the unchanged ones stay on the phone across updates.
    const kept = await cache.match(request, { ignoreVary: true, ignoreSearch: true });
    if (kept) return kept;
  } catch (error) {
    cache = null; // storage unavailable: straight to the network
  }
  const response = await fetch(request);
  if (cache && response.ok && response.status === 200 && response.type === "basic") {
    const copy = response.clone();
    event.waitUntil(
      cache
        .put(request, copy)
        .then(() => {
          putsSinceTrim += 1;
          if (putsSinceTrim < 25) return undefined;
          putsSinceTrim = 0;
          return trimStaticCache();
        })
        .catch(() => undefined)
    );
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  let url;
  try {
    url = new URL(request.url);
  } catch (error) {
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    // Keeps the worker alive until navigation preload settles (no cancelled-preload warning when the timeout answered first).
    if (event.preloadResponse) event.waitUntil(event.preloadResponse.then(() => undefined, () => undefined));
    event.respondWith(handleNavigation(event, url));
    return;
  }
  if (isHashedBuildFile(url.pathname) && !request.headers.has("range")) {
    event.respondWith(handleBuildFile(event));
  }
});

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (error) {
    payload = {};
  }

  const title = payload.title || "🧠 Rappel Flash - Médecine";
  const body = payload.body || "Une nouvelle flashcard t'attend.";
  const url = payload.url || "/dashboard/study?tab=flashcards";

  if (payload.kind === "admin-payment") {
    event.waitUntil(showAdminPaymentAlert(title, body, url, payload.tag));
    return;
  }

  // A notification only replaces an older one with the same tag: the server
  // gives one per subject (lib/push/dispatch.ts). Without one, it is a card.
  const tag = typeof payload.tag === "string" && payload.tag ? payload.tag : "medart-flashcard-reminder";
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag,
      renotify: true,
      data: { url },
    })
  );
});

/**
 * Admin payment alert (lib/push/admin-alerts.ts — only admin devices get
 * one): its own tag per receipt (never replaced by a reminder), kept on
 * screen until opened, and an open MedArt window plays the payment chime
 * (components/pwa/AdminPaymentChime.tsx). The notification is always shown.
 */
async function showAdminPaymentAlert(title, body, url, tag) {
  try {
    const windows = await clients.matchAll({ type: "window", includeUncontrolled: true });
    const at = Date.now();
    windows.forEach((client) => client.postMessage({ type: "medart:admin-payment", at }));
  } catch (error) {
    // No window to ring: the notification below is the alert.
  }
  const alertTag = typeof tag === "string" && tag ? tag : "medart-admin-payment";
  try {
    await self.registration.showNotification(title, {
      body,
      tag: alertTag,
      renotify: true,
      requireInteraction: true,
      icon: "/icons/icon-192.png",
      vibrate: [180, 90, 180, 90, 420],
      data: { url },
    });
  } catch (error) {
    // A browser refusing one of the extras still shows the plain alert.
    await self.registration.showNotification(title, { body, tag: alertTag, data: { url } });
  }
}

/**
 * Deep-links to the exact flashcard on the Flashcards tab, reusing an open
 * app tab when there is one. client.navigate() only works on tabs this
 * worker CONTROLS (it rejects on the "includeUncontrolled" ones — a click
 * then used to do nothing), so: navigate when possible, otherwise ask the
 * page itself to go there (PushClientFallbackProvider listens), otherwise
 * open a new window. Every step is guarded — a click always lands somewhere.
 */
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const rawUrl = (event.notification.data && event.notification.data.url) || "/dashboard/study?tab=flashcards";
  const targetUrl = new URL(rawUrl, self.location.origin).href;

  event.waitUntil(
    (async () => {
      const clientList = await clients.matchAll({ type: "window", includeUncontrolled: true });
      const appClient = clientList.find((client) => client.url.startsWith(self.location.origin));
      if (appClient) {
        try {
          if ("focus" in appClient) await appClient.focus();
        } catch (error) {
          // Focus can be refused (no user activation on some platforms) — keep going.
        }
        try {
          if ("navigate" in appClient) {
            const navigated = await appClient.navigate(targetUrl);
            if (navigated) return;
          }
        } catch (error) {
          // Uncontrolled tab: fall through to the message.
        }
        appClient.postMessage({ type: "medart:navigate", url: targetUrl });
        return;
      }
      if (clients.openWindow) await clients.openWindow(targetUrl);
    })()
  );
});
