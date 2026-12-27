// Keeps the app's own files on the device, as one set with the version they were built as. The build fills in the
// two names below. Game content is not kept here: it is the size of a game, not of an app.
const version = "7ba17c05f2879db5";
const files = ["./","./app/assetWorker-et9us3iT.js","./app/dz-C2eGiNp9.wasm","./app/etc-B-f0iDSb.wasm","./app/g1m-CqdiQew6.wasm","./app/g1t-Dk9VAhOt.wasm","./app/g2a-D7VKmBZ4.wasm","./app/index-BzCGscb3.css","./app/index-C4ve5FLN.js","./app/swf-C4OV1w9u.wasm","./app/upload-vAOIFauq.wasm","./icon.png","./manifest.webmanifest"];
const own = "memoria-player-";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(own + version).then((cache) => cache.addAll(files)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.startsWith(own) && name !== own + version)
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "take-over") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  const root = new URL("./", self.location.href);
  const home =
    request.mode === "navigate" &&
    (url.pathname === root.pathname || url.pathname === `${root.pathname}index.html`);
  const path = home ? "./" : `./${url.pathname.slice(root.pathname.length)}`;
  if (!home && !files.includes(path)) return;
  event.respondWith(
    caches
      .open(own + version)
      .then(async (cache) => (await cache.match(new URL(path, root).href)) ?? fetch(request)),
  );
});
