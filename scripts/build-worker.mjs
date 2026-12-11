import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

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

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (event.request.mode === "navigate" && url.pathname === "/") {
    event.respondWith(fetch(event.request).catch(async () => {
      const saved = await (await caches.open(CACHE)).match("/");
      return saved ?? new Response("Open SwiftRoute while online first.", { status: 503 });
    }));
  } else if (FILES.includes(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      return (await cache.match(url.pathname)) ?? fetch(event.request);
    })());
  }
});
`;

await writeFile(path.join(output, "sw.js"), worker);
