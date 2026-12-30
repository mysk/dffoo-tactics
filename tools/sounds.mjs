// Takes the sounds a battle plays out of ETERNA's banks, each as an AAC file of its own. The names are those of
// `src/presentation/sounds.ts`. ETERNA's own tools read the banks: vgmstream and FFmpeg, as its importer finds them.
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { allSounds } from "../src/presentation/sounds.ts";
import { packTrack } from "./importers.mjs";

const execute = promisify(execFile);
const banks = [
  ...["SE000_b", "SE002_b"].map((name) => `Sound Effects/${name}`),
  ...["AV003_b", "AV004_b", "AV057_b", "AV081_b", "AV114_b", "AV400_b"].map((name) => `Voices/${name}`),
];
/** Parts cut out of longer ones: where from, and how long, in seconds. */
const parts = {
  splash: { bank: "Sound Effects/SE001_b", stream: "se_outgame_event_water_step_3sec", from: 0, long: 0.26 },
};
/** Final Fantasy Tactics: its common battle, and the end of a burst. The lost battle is the game's own. */
const tracks = { battle: "BGM069", victory: "BGM417", defeat: "BGM014" };

/** What a bank holds: the names of each stream, by its number, and the part of it that goes round, in seconds. */
async function streamsOf(vgmstream, bank) {
  const { stdout } = await execute(vgmstream, ["-m", "-s", "1", "-S", "0", bank], { maxBuffer: 1 << 24 });
  return stdout
    .split(/^metadata for /m)
    .slice(1)
    .map((entry) => {
      const number = (field) => Number(new RegExp(`^${field}: (\\d+)`, "m").exec(entry)?.[1]);
      const name = /^stream name: (.+)$/m.exec(entry)?.[1].trim() ?? "";
      const [rate, start, end] = ["sample rate", "loop start", "loop end"].map(number);
      const names = name.slice(name.indexOf("/") + 1).split("; ");
      return { index: number("stream index") || 1, names, loop: { start: start / rate, end: end / rate } };
    });
}

export async function writeSounds(audio, to) {
  const { vgmstreamExecutable, ffmpegExecutable } = await import(
    new URL("../../eterna-game/tools/sbin-importer.mjs", import.meta.url).href
  );
  const [vgmstream, ffmpeg] = [vgmstreamExecutable(), ffmpegExecutable()];
  const made = await mkdtemp(join(tmpdir(), "dffoo-tactics-sounds-"));
  const folders = { sounds: join(to, "Sounds"), music: join(to, "Music") };
  for (const folder of Object.values(folders)) {
    await rm(folder, { recursive: true, force: true });
    await mkdir(folder, { recursive: true });
  }
  /** Decodes a stream once through, writes it as AAC and answers where that is. */
  const take = async (bank, index, name, rate, cut = []) => {
    const [wave, out] = ["wav", "m4a"].map((kind) => join(made, `${name}.${kind}`));
    await execute(vgmstream, ["-i", "-s", `${index}`, "-o", wave, bank]);
    const same = ["-map_metadata", "-1", "-fflags", "+bitexact", "-movflags", "+faststart"];
    await execute(ffmpeg, ["-v", "error", "-y", "-i", wave, ...cut, "-c:a", "aac", "-b:a", rate, ...same, out]);
    return out;
  };
  // An Editor that is open imports a file as soon as it is there, so each is put there whole.
  const sound = async (bank, index, name, cut) =>
    copyFile(await take(bank, index, name, "96k", cut), join(folders.sounds, `${name}.m4a`));
  try {
    const wanted = new Set(allSounds().filter((name) => !(name in parts)));
    const jobs = [];
    for (const name of banks) {
      const bank = join(audio, `${name}.sbin`);
      for (const { index, names } of await streamsOf(vgmstream, bank))
        for (const name of names) if (wanted.delete(name)) jobs.push(() => sound(bank, index, name));
    }
    if (wanted.size) throw new Error(`No bank of ETERNA's holds ${[...wanted].join(", ")}.`);
    for (const [name, { bank: from, stream, ...part }] of Object.entries(parts)) {
      const bank = join(audio, `${from}.sbin`);
      const found = (await streamsOf(vgmstream, bank)).find(({ names }) => names.includes(stream));
      if (!found) throw new Error(`${from} holds no ${stream}.`);
      const fades = `afade=t=out:st=${part.long * 0.4}:d=${part.long * 0.6}`;
      const cut = ["-ss", `${part.from}`, "-t", `${part.long}`, "-af", fades];
      jobs.push(() => sound(bank, found.index, name, cut));
    }
    for (const [name, from] of Object.entries(tracks)) {
      const bank = join(audio, `Music/${from}.sbin`);
      const [{ index, loop }] = await streamsOf(vgmstream, bank);
      jobs.push(async () => {
        const out = await take(bank, index, name, "160k");
        await writeFile(join(folders.music, `${name}.track`), packTrack(await readFile(out), loop));
      });
    }
    const count = jobs.length;
    const next = async () => {
      for (let job = jobs.pop(); job; job = jobs.pop()) await job();
    };
    await Promise.all(Array.from({ length: 6 }, next));
    return count;
  } finally {
    await rm(made, { recursive: true, force: true });
  }
}
