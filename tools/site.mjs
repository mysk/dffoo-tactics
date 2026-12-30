// Puts the last build at the root of the repository, which is what GitHub Pages serves. The build's folders take the
// place of those of the build before; its `_headers` is for other hosts and is left out.
import { cp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL("../", import.meta.url));
const built = join(here, "Builds/Web");
const folders = ["app", "content"];
const files = ["index.html", "manifest.webmanifest", "icon.png", "sw.js", "build.json"];

const { version } = JSON.parse(
  await readFile(join(built, "build.json"), "utf8").catch(() => {
    throw new Error("There is no build. Run `npm run build` first.");
  }),
);
for (const name of folders) await rm(join(here, name), { recursive: true, force: true });
for (const name of [...folders, ...files]) await cp(join(built, name), join(here, name), { recursive: true });
console.log(`The site is build ${version}. Commit and push it to publish.`);
