// Keeps the app's own files on the device, as one set with the version they were built as, and the game's content
// as the project's `player.offline` says. The build fills in the three names below.
const version = "3e7e5f0c4f344893";
const files = ["./","./app/assetWorker-Bev8cO58.js","./app/index-CP-nwep1.css","./app/index-TpOvkPcd.js","./icon.png","./manifest.webmanifest"];
// "played" keeps each file of the content as it is fetched, "all" does too and fetches the rest itself, and "none"
// keeps nothing of it.
const offline = "played";
const own = "memoria-player-";
const root = new URL("./", self.location.href);
// The content of the game at this address: another game of the same site keeps its own.
const contentCache = `memoria-content:${root.pathname}`;
const indexPath = "./content/index.json";
const indexAddress = new URL(indexPath, root).href;
const contentBase = new URL("./content/", root).href;
// The pages of the game are told of each file as it is kept, by its place in the content folder.
const pages = "BroadcastChannel" in self ? new BroadcastChannel(contentCache) : undefined;
// A file of the content is named by the hash of its bytes, so what is kept under its address is never stale.
const contentFile = /^\.\/content\/[0-9a-f]{2}\/[0-9a-f]{62}(\.[a-z0-9]+)?$/;
// Where the browser has Background Fetch, a page of the game has the browser fetch all the content as a download of
// the browser's own, which goes on with the game closed. A worker may not start one. Each is named after the game
// and the index it fetches the files of, and one that failed or was called off is noted beside the content.
const background = offline === "all" ? self.registration?.backgroundFetch : undefined;
const fetchName = `${contentCache}#`;
const leftAddress = new URL("./content/background-fetch.json", root).href;
// Whether this worker fetches all the content itself: where no browser's download does, and once a page says so.
let itself = !background;
// A build may hold its textures in several sets, of which this device plays with one. A page says which as it
// starts, and it is noted beside the content, since a worker is started with no page too. Of such a build only the
// files of that set are fetched and kept: a device has one set, never two.
const setAddress = new URL("./content/texture-set.json", root).href;
let textureSet;

/** The name of the set of textures a page last said this device plays with. Nothing where none has said. */
function chosenSet() {
  textureSet ??= caches
    .open(contentCache)
    .then((cache) => cache.match(setAddress))
    .then((kept) => (kept ? kept.text() : undefined))
    .catch(() => undefined);
  return textureSet;
}

/**
 * Takes the set a page says this device plays with. Where it is another than before, the fetching of all the
 * content starts again for it, what was kept of the set before is dropped, and a download of the browser's for that
 * one is called off. Answers whether it is another.
 */
async function chooseSet(name) {
  if ((await chosenSet()) === name) return false;
  textureSet = Promise.resolve(name);
  const cache = await caches.open(contentCache);
  await cache.put(setAddress, new Response(name)).catch(() => {});
  run++;
  listed = undefined;
  complete = undefined;
  resumed = false;
  const index = await keptIndex(cache);
  if (index !== undefined) {
    await dropUnlisted(cache, index).catch(() => {});
    leaving = leaving.then(() => leaveOthers(index)).catch(() => {});
  }
  return true;
}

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
            .filter(
              (name) =>
                (name.startsWith(own) && name !== own + version) ||
                (name === contentCache && offline === "none"),
            )
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  );
  // The rest of the content is fetched from here on. Nothing waits for it: a page is answered meanwhile.
  void resume();
});

self.addEventListener("message", (event) => {
  if (event.data === "take-over") self.skipWaiting();
  // A page that is open says so now and then, so that the fetching of all the content goes on beside it. Where the
  // browser could have fetched it, the page says so only once no download of the browser's is to fetch it.
  if (event.data === "keep-content") {
    if (!itself) {
      itself = true;
      resumed = false;
    }
    event.waitUntil(going());
  }
  // A page says which set of the build's textures this device plays with.
  if (offline !== "none" && typeof event.data?.textureSet === "string") {
    const { textureSet: name } = event.data;
    choosing = choosing.then(() => chooseSet(name)).catch(() => false);
    // The fetching goes on for the set, and nothing a page asks next waits for more than the taking of it.
    event.waitUntil(choosing.then((changed) => changed && going()));
  }
  // A page asks which build these files are, and is answered through the port it sends.
  if (event.data === "build-version") event.ports?.[0]?.postMessage(version);
  // A page asks what a download of the browser's would have to fetch, and is answered through the port it sends.
  if (event.data === "missing-content") {
    const [port] = event.ports ?? [];
    event.waitUntil(
      missing()
        .catch(() => ({}))
        .then((answer) => port?.postMessage(answer)),
    );
  }
});

/**
 * The addresses of the files an index lists: `every` one, and `set`, those of the set of textures named `chosen`.
 * An index with no sets has one, which is all of it. `set` is nothing where the index has sets and none is of the
 * name: nothing is then fetched ahead until a page says which the device plays with. Nothing at all where it is no
 * index this worker reads.
 *
 * The index lists under `textures` each set with `files`: pairs of a file of the full set and the file this set
 * holds in its stead, as numbers in `content`. What any set holds in such a stead is that set's alone. A compressed
 * set has a `format` and a `decoder`, the files of what unpacks its textures by their numbers, which are its own
 * too.
 */
function listedIn(index, chosen) {
  try {
    const { content, textures } = JSON.parse(index);
    if (!Array.isArray(content)) return undefined;
    const every = content.map(([place]) => contentBase + place);
    if (!Array.isArray(textures)) return { every, set: every, several: false };
    const held = (set) => (Array.isArray(set?.files) ? set.files : []);
    // What unpacks a compressed set's textures: files of that set, and of no set that is not compressed.
    const unpacking = (set) =>
      set?.decoder && typeof set.decoder === "object" ? Object.values(set.decoder) : [];
    // A set kept in a form this player does not read is none of its own. It reads compressed sets of KTX2.
    const mine = textures.find(
      (set) => (set?.format === undefined || set.format === "ktx2") && set?.name === chosen,
    );
    if (!mine) return { every, several: true };
    const apart = new Set(textures.flatMap((set) => [...held(set).map(([, to]) => to), ...unpacking(set)]));
    const swapped = new Map(held(mine));
    const set = new Set();
    every.forEach((_, at) => {
      if (!apart.has(at)) set.add(every[swapped.get(at) ?? at]);
    });
    for (const at of unpacking(mine)) if (every[at] !== undefined) set.add(every[at]);
    return { every, set: [...set], several: true };
  } catch {
    // What is no index lists nothing.
    return undefined;
  }
}

/** The addresses of the files an index lists for the set of textures this device plays with: see `listedIn`. */
async function listedFor(index) {
  return listedIn(index, await chosenSet())?.set;
}

/**
 * Drops the files no build names any more: those the index just fetched does not list, and those it lists for
 * another set of textures than the device plays with.
 */
async function dropUnlisted(cache, index) {
  const lists = listedIn(index, await chosenSet());
  if (!lists) return;
  const named = new Set([...(lists.set ?? lists.every), indexAddress, leftAddress, setAddress]);
  for (const request of await cache.keys()) if (!named.has(request.url)) await cache.delete(request);
}

/**
 * The index is asked of the network each time, and is the one last fetched where there is no network. With "all",
 * the files of the index that came are fetched from then on, in place of those of the index before it.
 */
async function contentIndex(request) {
  const cache = await caches.open(contentCache);
  try {
    const answer = await fetch(request, { cache: "no-cache" });
    if (answer.ok) {
      const index = await answer.clone().text();
      await cache.put(indexAddress, answer.clone());
      await dropUnlisted(cache, index).catch(() => {});
      leaving = leaveOthers(index).catch(() => {});
      void keepAll(index);
    }
    return answer;
  } catch (error) {
    const kept = await cache.match(indexAddress);
    if (!kept) throw error;
    // With no network the files of the index last fetched are still tried, each time later.
    void keepAll(await kept.clone().text());
    return kept;
  }
}

// The files being fetched to be kept, by address. A file is asked of the network once, whoever asks for it: a page,
// the fetching of all the content, or both.
const keeping = new Map();

/**
 * Fetches a file of the content and keeps it. Answers the network's `answer`, whose body is left for a copy to
 * read, with `kept` where the file is now on the device and `full` where the device had no room for it.
 */
function keep(address, request, low) {
  let pending = keeping.get(address);
  if (!pending) {
    pending = (async () => {
      const answer = await fetch(request, low ? { priority: "low" } : undefined);
      if (answer.status !== 200) return { answer };
      try {
        await (await caches.open(contentCache)).put(address, answer.clone());
      } catch {
        // A device with no room left keeps nothing more.
        return { answer, full: true };
      }
      pages?.postMessage({ kept: address.slice(contentBase.length) });
      return { answer, kept: true };
    })().finally(() => keeping.delete(address));
    keeping.set(address, pending);
  }
  return pending;
}

// How many files a page is waiting for, and what waits until it is waiting for none.
let asked = 0;
const waiting = [];

/** Resolves once no page is waiting for a file: what a page asks for goes first. */
async function quiet() {
  while (asked) await new Promise((go) => waiting.push(go));
}

// The fetching of all the content: `run` counts the indexes it was started for, `listed` is the index it is fetching
// the files of, `working` is settled once it has stopped, and `complete` is the index all of whose files are kept.
let run = 0;
let listed;
let working;
let complete;

/**
 * Fetches every file an index lists that is not kept, two at a time, each at low priority and none while a page is
 * waiting for a file. What is kept already is passed over, so a worker that was stopped goes on where it left off.
 * A file that could not be fetched is tried again later, after five seconds at first and then at twice the wait each
 * time, up to a minute. It stops for a newer index, which starts it again, and where the device has no room left.
 */
async function fetchAll(mine, index) {
  const all = await listedFor(index);
  if (!all || run !== mine) return;
  const cache = await caches.open(contentCache);
  for (let pause = 5_000; run === mine; pause = Math.min(pause * 2, 60_000)) {
    const have = new Set((await cache.keys()).map(({ url }) => url));
    const missing = all.filter((address) => !have.has(address));
    let next = 0;
    let failed = false;
    let full = false;
    const work = async () => {
      while (next < missing.length) {
        const address = missing[next++];
        await quiet();
        if (run !== mine || full) return;
        // A page may have fetched it meanwhile.
        if (await cache.match(address)) continue;
        const got = await keep(address, address, true).catch(() => ({}));
        if (got.full) full = true;
        else if (!got.kept) failed = true;
      }
    };
    await Promise.all([work(), work()]);
    if (run !== mine || full) return;
    if (!failed) {
      complete = index;
      return;
    }
    // Without a network, or with a host that is not answering: later.
    await new Promise((go) => setTimeout(go, pause));
  }
}

/** Starts the fetching of all of an index's content, where the project keeps all of it and it is not under way. */
function keepAll(index) {
  if (offline !== "all" || index === complete || (index === listed && working)) return working;
  // Where the browser can fetch the content, nothing is fetched here until a page says that it does not.
  if (!itself) return undefined;
  const mine = ++run;
  listed = index;
  const started = fetchAll(mine, index).finally(() => {
    if (working === started) working = undefined;
  });
  working = started;
  return started;
}

// Whether this worker has gone on with the fetching since it was started.
let resumed = false;

/**
 * Goes on with the fetching of all the content as the worker starts: with the index the host has now, or with the
 * one last fetched where there is no network.
 */
async function resume() {
  if (offline !== "all" || resumed) return;
  resumed = true;
  await contentIndex(new Request(indexAddress)).catch(() => {});
  await working;
}

// How long one event keeps the worker going for the fetching: less than a browser allows an event to take.
const held = 240_000;

/**
 * What an event waits on so that the browser keeps the worker while all the content is fetched, whether or not a
 * page stays open: the fetching, or the most one event may hold the worker for. What is not done by then is gone on
 * with as the worker is next started.
 */
function going() {
  if (offline !== "all") return Promise.resolve();
  return Promise.race([
    Promise.resolve(working ?? resume()).catch(() => {}),
    new Promise((go) => setTimeout(go, held)),
  ]);
}

/**
 * The name of the browser's download of the files an index lists: the same for the same build, each time, and
 * another for each set of its textures where it has several.
 */
async function fetchId(index) {
  const chosen = await chosenSet();
  const lists = listedIn(index, chosen);
  const named = lists?.several && lists.set ? `${index}\n${chosen}` : index;
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(named));
  const start = [...new Uint8Array(hash).slice(0, 8)];
  return fetchName + start.map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// What goes on once the download that was called off for a newer index has been taken from, by its name, the
// calling off that is under way, and the taking that is.
const called = new Map();
let leaving = Promise.resolve();
let taking = Promise.resolve();
// The taking of the set of textures a page has said, which what a page asks next waits for.
let choosing = Promise.resolve();

/**
 * Calls off the browser's downloads for any index but this one: a new build's files are not fetched beside an old
 * build's. What such a download had brought that this index lists is kept, and the rest of it is dropped.
 */
async function leaveOthers(index) {
  if (!background) return;
  const id = await fetchId(index);
  for (const each of await background.getIds()) {
    if (!each.startsWith(fetchName) || each === id) continue;
    const other = await background.get(each);
    if (!other) continue;
    const taken = new Promise((go) => called.set(each, go));
    // What it had brought is taken as the browser tells of the end, which is waited for a moment.
    if (await other.abort()) await Promise.race([taken, new Promise((go) => setTimeout(go, 5_000))]);
    called.delete(each);
  }
}

/** The index last fetched, as it is kept. */
async function keptIndex(cache) {
  const kept = await cache.match(indexAddress);
  return kept ? kept.text() : undefined;
}

/**
 * What a page is answered that asks what the browser should fetch: the name of the download and the places of the
 * files of the index last fetched that are not kept, or that such a download is `active` already. Nothing of it
 * where the browser is not to fetch them: it has no Background Fetch, there is no index, or its download of this
 * index failed or was called off before, so that this worker fetches the rest itself.
 */
async function missing() {
  if (!background) return {};
  await choosing;
  await leaving;
  await taking;
  const cache = await caches.open(contentCache);
  const index = await keptIndex(cache);
  const all = index === undefined ? undefined : await listedFor(index);
  if (!all || (itself && working)) return {};
  const id = await fetchId(index);
  if (await background.get(id)) return { id, active: true };
  const left = await cache.match(leftAddress);
  if (left && (await left.text()) === id) return {};
  const have = new Set((await cache.keys()).map(({ url }) => url));
  const places = all
    .filter((address) => !have.has(address) && !keeping.has(address))
    .map((address) => address.slice(contentBase.length));
  return { id, places };
}

/**
 * Keeps what a download of the browser's has brought, under the addresses this worker keeps the content by, and
 * tells the pages of each file. Only what the index last fetched lists is kept: a download for the index of a build
 * before leaves nothing of that build's own. Answers whether the download was for that index, and the index.
 */
async function take(fetching) {
  const cache = await caches.open(contentCache);
  const index = await keptIndex(cache);
  const all = new Set((index === undefined ? undefined : await listedFor(index)) ?? []);
  let full = false;
  for (const record of await fetching.matchAll()) {
    const address = record.request.url;
    if (full || !all.has(address)) continue;
    // A file that had not come when the download ended has no answer, and one the host refused has not its bytes.
    const answer = await record.responseReady.catch(() => undefined);
    if (answer?.status !== 200 || (await cache.match(address))) continue;
    try {
      await cache.put(address, answer);
    } catch {
      // A device with no room left keeps nothing more.
      full = true;
      continue;
    }
    pages?.postMessage({ kept: address.slice(contentBase.length) });
  }
  const mine = index !== undefined && fetching.id === (await fetchId(index));
  return { mine, index, all, cache };
}

/** The game's name, as the manifest kept with the app has it. */
async function gameName() {
  const kept = await (await caches.open(own + version)).match(new URL("./manifest.webmanifest", root).href);
  return kept ? (await kept.json()).name : undefined;
}

/**
 * What is done as a download of the browser's ends, however it ends: what it brought is kept, and the pages are told
 * that it has ended. `after` is what the kind of ending adds.
 */
function ended(event, after) {
  const work = taking
    .then(() => take(event.registration))
    .then(after)
    .catch(() => {})
    .then(() => {
      called.get(event.registration.id)?.();
      pages?.postMessage({ fetched: event.registration.id });
    });
  taking = work;
  event.waitUntil(work);
}

/** Notes that the browser's download of an index is not to be started again: this worker fetches the rest. */
const leave = (cache, id) => cache.put(leftAddress, new Response(id)).catch(() => {});

self.addEventListener("backgroundfetchsuccess", (event) =>
  ended(event, async ({ mine, index, all, cache }) => {
    if (!mine) return;
    const have = new Set((await cache.keys()).map(({ url }) => url));
    // A download holds a part of a large game: the game is all here once nothing the index lists is missing.
    if (![...all].every((address) => have.has(address))) return;
    complete = index;
    const name = await gameName().catch(() => undefined);
    if (name) await event.updateUI({ title: `${name} can be played offline` }).catch(() => {});
  }),
);

// What had come is kept, and the rest is fetched as it is in a browser with no such download: by this worker, from
// now for as long as the browser keeps it, and from where it stopped each time the game is opened.
self.addEventListener("backgroundfetchfail", (event) =>
  ended(event, async ({ mine, cache }) => {
    if (!mine) return;
    await leave(cache, event.registration.id);
    itself = true;
    resumed = false;
    event.waitUntil(going());
  }),
);

// Called off by the player, by a page that saw nothing come of it, or here for a newer index. The first two are
// not started again for this build.
self.addEventListener("backgroundfetchabort", (event) =>
  ended(event, async ({ mine, cache }) => {
    if (mine) await leave(cache, event.registration.id);
  }),
);

/** Shows the game: the page of it that is open, or a new one. */
async function show() {
  const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const page = open.find(({ url }) => url.startsWith(root.href));
  if (page) return page.focus();
  return self.clients.openWindow(root.href);
}

self.addEventListener("backgroundfetchclick", (event) => event.waitUntil(show().catch(() => {})));

/** The part of a kept file a request asks for by its `Range`, as a sound or a film that is played asks. */
async function partOf(kept, range) {
  const asked = /^bytes=(\d*)-(\d*)$/.exec(range);
  const bytes = await kept.arrayBuffer();
  if (!asked || (!asked[1] && !asked[2])) return new Response(bytes, { headers: kept.headers });
  const end = asked[1] && asked[2] ? Math.min(Number(asked[2]), bytes.byteLength - 1) : bytes.byteLength - 1;
  const start = asked[1] ? Number(asked[1]) : Math.max(0, bytes.byteLength - Number(asked[2]));
  if (start > end)
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${bytes.byteLength}` } });
  const headers = new Headers(kept.headers);
  headers.set("Content-Range", `bytes ${start}-${end}/${bytes.byteLength}`);
  headers.set("Content-Length", String(end - start + 1));
  return new Response(bytes.slice(start, end + 1), { status: 206, headers });
}

/** A file of the content: the one kept, or the network's, which is kept before it is answered with. */
async function content(request, address) {
  const cache = await caches.open(contentCache);
  const range = request.headers.get("range");
  const kept = await cache.match(address);
  if (kept) return range ? partOf(kept, range) : kept;
  // A part of a file is not the file: it is answered as the network gives it, and nothing is kept.
  if (range) return fetch(request);
  asked++;
  try {
    // The page is answered once the file is kept, so what it has fetched it can play without a network. A file
    // that could not be kept is answered from the network, and the game goes on.
    const got = await keep(address, request);
    return (got.kept && (await cache.match(address))) || got.answer.clone();
  } finally {
    asked--;
    if (!asked) for (const go of waiting.splice(0)) go();
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(root.pathname)) return;
  const home =
    request.mode === "navigate" &&
    (url.pathname === root.pathname || url.pathname === `${root.pathname}index.html`);
  const path = home ? "./" : `./${url.pathname.slice(root.pathname.length)}`;
  if (offline !== "none" && path === indexPath) {
    const answer = contentIndex(request);
    event.waitUntil(answer.then(going, going));
    return event.respondWith(answer);
  }
  if (offline !== "none" && contentFile.test(path)) {
    event.waitUntil(going());
    return event.respondWith(content(request, new URL(path, root).href));
  }
  if (!home && !files.includes(path)) return;
  event.respondWith(
    caches
      .open(own + version)
      .then(async (cache) => (await cache.match(new URL(path, root).href)) ?? fetch(request)),
  );
});
