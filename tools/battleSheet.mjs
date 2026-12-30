// The battle sheet with only the pages the scenes show. ETERNA's holds 612 and is 20 MB once expanded, which the
// engine does again for each page it takes. A page left out holds a small one in its place, so the numbers stay.
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { openResource } from "@memoriaengine/formats/content";

export const battleSheet = "Interface/Atlases/battle.g1t";

/** The pages of the sheet that the interfaces of the scenes in a folder name. */
async function pagesShown(scenes) {
  const pages = new Set();
  const look = (value) => {
    if (!value || typeof value !== "object") return;
    const { source, pages: some } = value;
    if (typeof source === "string" && source.startsWith(battleSheet))
      for (const page of some ?? [Number(source.split("#")[1] ?? 0)]) pages.add(page);
    Object.values(value).forEach(look);
  };
  for (const name of await readdir(scenes))
    if (name.endsWith(".scene.json")) look(JSON.parse(await readFile(join(scenes, name), "utf8")));
  return pages;
}

export async function writeBattleSheet(from, to, scenes) {
  const { bytes } = await openResource("sheet.g1t.dz", Uint8Array.from(await readFile(from)));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const [table, count] = [view.getUint32(12, true), view.getUint32(16, true)];
  const start = (page) => (page < count ? table + view.getUint32(table + page * 4, true) : bytes.length);
  const texture = (page) => bytes.subarray(start(page), start(page + 1));
  const shown = await pagesShown(scenes);
  const smallest = Array.from({ length: count }, (_, page) => texture(page)).reduce((a, b) =>
    b.length < a.length ? b : a,
  );
  const kept = Array.from({ length: count }, (_, page) => (shown.has(page) ? texture(page) : smallest));
  const head = table + count * 4;
  const made = new Uint8Array(kept.reduce((sum, { length }) => sum + length, head));
  made.set(bytes.subarray(0, head));
  const written = new DataView(made.buffer);
  written.setUint32(8, made.length, true);
  let at = head;
  kept.forEach((each, page) => {
    written.setUint32(table + page * 4, at - table, true);
    made.set(each, at);
    at += each.length;
  });
  await mkdir(dirname(to), { recursive: true });
  await writeFile(to, made);
  return shown.size;
}
