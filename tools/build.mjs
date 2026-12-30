// Builds the Web player with Memoria's own build. On Windows a scanner or a watcher can hold the new folder open for
// a moment as it is renamed into place, which that build takes as a failure: here such a rename is tried again.
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { fileURLToPath } from "node:url";
import { setTimeout as pause } from "node:timers/promises";

const { rename } = fs.promises;
fs.promises.rename = async (from, to) => {
  for (let left = 40; ; left--) {
    try {
      return await rename(from, to);
    } catch (error) {
      if (!left || !["EPERM", "EACCES", "EBUSY"].includes(error.code)) throw error;
      await pause(150);
    }
  }
};
syncBuiltinESMExports();

const { buildWebPlayer } = await import("@memoriaengine/memoria");
const { output, files, said } = await buildWebPlayer(
  fileURLToPath(new URL("../dffoo-tactics.project.json", import.meta.url)),
  undefined,
  { say: (line) => console.error(line) },
);
for (const line of said) console.log(line);
console.log(`Built with ${files} content files in ${output}`);
