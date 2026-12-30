// Serves the last build, for a browser to play. Memoria's player keeps itself on the device, so that a visit after a
// build would open the build before it, and only the next one the new. Here the browser is given a worker that keeps
// nothing. The address is not 5195, where Memoria's own server may have left a browser an earlier build.
//
// With `--open` the game has a window of its own, which may sound from the start: a tab may not before it
// is touched. That takes Chrome or Edge with a profile of the game's own. The server ends as that window is closed.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { serveWebPlayer } from "@memoriaengine/memoria";

const worker = `
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith("memoria-player-")) await caches.delete(name);
  await self.registration.unregister();
})()));
`;

const root = fileURLToPath(new URL("../Builds/Web", import.meta.url));
const { server, port } = await serveWebPlayer(root, { port: Number(process.env.PORT ?? 5196) });
const [answer] = server.listeners("request");
server.removeAllListeners("request");
server.on("request", (request, response) => {
  if (request.url?.split("?")[0] !== "/sw.js") return answer(request, response);
  response.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" });
  response.end(worker);
});
const address = `http://localhost:${port}/`;
console.log(address);

if (process.argv.includes("--open")) {
  const { ProgramFiles = "", "ProgramFiles(x86)": x86 = "", LOCALAPPDATA = "" } = process.env;
  const browser = ["Google/Chrome/Application/chrome.exe", "Microsoft/Edge/Application/msedge.exe"]
    .flatMap((name) => [ProgramFiles, x86, LOCALAPPDATA].filter(Boolean).map((folder) => join(folder, name)))
    .find((file) => existsSync(file));
  if (!browser) console.log("Neither Chrome nor Edge was found. Open the address above in a browser.");
  else {
    const profile = fileURLToPath(new URL("../Library/Player", import.meta.url));
    const window = spawn(browser, [
      `--app=${address}`,
      "--start-maximized",
      "--autoplay-policy=no-user-gesture-required",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      ...(process.env.PLAYER_FLAGS?.split(" ") ?? []),
    ]);
    window.on("error", (error) => console.error(error.message));
    window.on("exit", () => process.exit());
  }
}
