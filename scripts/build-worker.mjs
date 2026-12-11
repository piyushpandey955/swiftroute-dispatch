import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { databaseName, databaseVersion, shiftKey, shiftStore } from "../lib/storage-schema.mjs";

const output = "out";

async function listFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const paths = await Promise.all(entries.map((entry) => {
    const filename = path.join(directory, entry.name);
    return entry.isDirectory() ? listFiles(filename) : filename;
  }));
  return paths.flat();
}

const assets = (await listFiles(path.join(output, "_next", "static"))).sort();
const hash = createHash("sha256");
for (const file of [path.join(output, "index.html"), path.join(output, "mark.svg"), ...assets]) {
  hash.update(await readFile(file));
}

const cacheName = `swiftroute-${hash.digest("hex").slice(0, 12)}`;
const urls = ["/", "/mark.svg", ...assets.map((file) => "/" + path.relative(output, file).split(path.sep).join("/"))];

const worker = `
const CACHE = ${JSON.stringify(cacheName)};
const FILES = ${JSON.stringify(urls)};
const DB = ${JSON.stringify(databaseName)};
const STORE = ${JSON.stringify(shiftStore)};
const SHIFT = ${JSON.stringify(shiftKey)};

function isNetworkCut() {
  return new Promise((resolve) => {
    const open = indexedDB.open(DB, ${databaseVersion});
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => resolve(false);
    open.onsuccess = () => {
      const database = open.result;
      const transaction = database.transaction(STORE);
      const request = transaction.objectStore(STORE).get(SHIFT);
      request.onsuccess = () => resolve(request.result?.simulatedOffline === true);
      request.onerror = () => resolve(false);
      transaction.oncomplete = () => database.close();
      transaction.onabort = () => database.close();
    };
  });
}

self.addEventListener("install", (event) => {
  // Keep the previous version until the entire new version is available offline.
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith("swiftroute-") && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data === "swift-network-test") event.ports[0]?.postMessage(true);
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    const canUseCache = request.method === "GET" && FILES.includes(url.pathname);
    const networkCut = await isNetworkCut();

    // Use the same saved files for the demo cut and a genuine offline reload.
    if (request.mode === "navigate" && url.pathname === "/") {
      if (!networkCut) {
        try {
          return await fetch(request);
        } catch {
          // Fall back if the browser cannot reach the site.
        }
      }
      const saved = await (await caches.open(CACHE)).match("/");
      return saved ?? new Response("Open SwiftRoute while online first.", { status: 503 });
    }

    if (canUseCache) {
      const saved = await (await caches.open(CACHE)).match(url.pathname);
      if (saved) return saved;
    }

    // The connection check is deliberately absent from the cache.
    return networkCut ? Response.error() : fetch(request);
  })());
});
`;

await writeFile(path.join(output, "sw.js"), worker);
