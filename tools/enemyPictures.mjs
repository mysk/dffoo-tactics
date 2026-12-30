// The pictures of the enemies, from the drawings in Art/Enemies: a portrait for the cards, and one for the turn track
// in the frame that ETERNA's pictures of its heroes share.
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { decodeG1tPlane, openResource } from "@memoriaengine/formats/content";

/** What of each drawing is shown, in its own points: the left, top and width. The height follows. */
const shown = {
  goblin: { portrait: [172, 98, 480], track: [192, 266, 330] },
  skeleton: { portrait: [295, 80, 310], track: [338, 176, 190] },
  "iron-giant": { portrait: [240, 168, 290], track: [306, 238, 170] },
};
const track = { side: 64, size: [60, 40] };
const portrait = { side: 512, size: [400, 388] };
/**
 * How far in from its edges a portrait fades: above and below as deep on the cards as ETERNA's of its heroes, whose
 * outer 32 rows of 184 do; at the sides only enough for arms that go on past them.
 */
const fade = { ends: 75, sides: 28 };
/** ETERNA's own curve for it, from an edge inwards. */
const faded = (from, depth) => 1 - Math.max(0, 1 - from / depth) ** 2;

/** A PNG of eight bits a channel with alpha, as those here are. */
async function readPng(path) {
  const file = await readFile(path);
  const [width, height] = [file.readUInt32BE(16), file.readUInt32BE(20)];
  if (file[24] !== 8 || file[25] !== 6 || file[28]) throw new Error(`${path}: expected a plain 8-bit RGBA PNG`);
  const parts = [];
  for (let at = 8; at < file.length; ) {
    const size = file.readUInt32BE(at);
    if (file.toString("latin1", at + 4, at + 8) === "IDAT") parts.push(file.subarray(at + 8, at + 8 + size));
    at += size + 12;
  }
  const packed = inflateSync(Buffer.concat(parts));
  const row = width * 4;
  const rgba = new Uint8Array(row * height);
  for (let y = 0; y < height; y++) {
    const filter = packed[y * (row + 1)];
    for (let x = 0; x < row; x++) {
      const at = y * row + x;
      const left = x < 4 ? 0 : rgba[at - 4];
      const up = y ? rgba[at - row] : 0;
      const corner = x < 4 || !y ? 0 : rgba[at - row - 4];
      const guess = left + up - corner;
      const [a, b, c] = [left, up, corner].map((value) => Math.abs(guess - value));
      const paeth = a <= b && a <= c ? left : b <= c ? up : corner;
      rgba[at] = packed[y * (row + 1) + 1 + x] + [0, left, up, (left + up) >> 1, paeth][filter];
    }
  }
  return { width, height, rgba };
}

/** Part of a drawing at another size: each point the mean of all that falls on it, its colour weighed by its alpha. */
function resized({ width, height, rgba }, [left, top, wide], [w, h]) {
  const step = wide / w;
  const fine = Math.ceil(step * 1.5);
  const made = new Float64Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const at = (y * w + x) * 4;
      for (let i = 0; i < fine * fine; i++) {
        const px = Math.floor(left + (x + ((i % fine) + 0.5) / fine) * step);
        const py = Math.floor(top + (y + (Math.floor(i / fine) + 0.5) / fine) * step);
        if (px < 0 || py < 0 || px >= width || py >= height) continue;
        const from = (py * width + px) * 4;
        for (let channel = 0; channel < 3; channel++) made[at + channel] += rgba[from + channel] * rgba[from + 3];
        made[at + 3] += rgba[from + 3];
      }
      if (made[at + 3]) for (let channel = 0; channel < 3; channel++) made[at + channel] /= made[at + 3];
      made[at + 3] /= fine * fine;
    }
  return made;
}

/** A page of plain colour, headed as one of the heroes' pictures is. */
function g1t(hero, side) {
  const head = hero.length - track.side * track.side * 4;
  const made = new Uint8Array(head + side * side * 4);
  made.set(hero.subarray(0, head));
  const view = new DataView(made.buffer);
  view.setUint32(8, made.length, true);
  const power = Math.log2(side);
  made[view.getUint32(12, true) + 4 + 2] = power | (power << 4);
  return { made, pixels: made.subarray(head) };
}

/** The frame the heroes' pictures share, and how open it is at each point to what is behind it. */
async function heroFrame(from) {
  const names = (await readdir(from)).filter((name) => /^stl_chara_btl_ctb_00000\d{3}\./.test(name));
  const heroes = await Promise.all(
    names.slice(0, 80).map(async (name) => {
      const { bytes } = await openResource(name, Uint8Array.from(await readFile(join(from, name))));
      return { bytes, ...(await decodeG1tPlane(bytes, 0)) };
    }),
  );
  const count = track.side * track.side;
  const [frame, open] = [new Float64Array(count * 4), new Float64Array(count)];
  for (let at = 0; at < count; at++) {
    let spread = 0;
    for (let channel = 0; channel < 4; channel++) {
      const seen = heroes.map(({ rgba }) => rgba[at * 4 + channel]).sort((a, b) => a - b);
      const part = (share) => seen[Math.floor(seen.length * share)];
      frame[at * 4 + channel] = part(0.5);
      if (channel < 3) spread = Math.max(spread, part(0.8) - part(0.2));
    }
    // What hardly differs from one to the next is the frame, but for the blue behind the heroes.
    const [red, , blue] = frame.subarray(at * 4, at * 4 + 3);
    open[at] = Math.min(1, Math.max(0, (spread - 24) / 36, (blue - red - 12) / 16));
  }
  return { hero: heroes[0].bytes, frame, open };
}

export async function writeEnemyPictures(textures, art, to) {
  const { hero, frame, open } = await heroFrame(textures);
  await mkdir(to, { recursive: true });
  for (const [name, places] of Object.entries(shown)) {
    const drawing = await readPng(join(art, `${name}.png`));
    {
      const [w, h] = track.size;
      const face = resized(drawing, places.track, track.size);
      const { made, pixels } = g1t(hero, track.side);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const [at, from] = [y * track.side + x, (y * w + x) * 4];
          const over = face[from + 3] / 255;
          // Behind it is the brown of the plates ETERNA has for enemies.
          const shade = 1.15 - (y / h) * 0.6;
          [104, 62, 50].forEach((back, channel) => {
            const inside = face[from + channel] * over + back * shade * (1 - over);
            pixels[at * 4 + channel] = inside * open[at] + frame[at * 4 + channel] * (1 - open[at]);
          });
          pixels[at * 4 + 3] = frame[at * 4 + 3];
        }
      await writeFile(join(to, `${name}-track.g1t`), made);
    }
    const [w, h] = portrait.size;
    const bust = resized(drawing, places.portrait, portrait.size);
    const { made, pixels } = g1t(hero, portrait.side);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const [at, from] = [(y * portrait.side + x) * 4, (y * w + x) * 4];
        for (let channel = 0; channel < 3; channel++) pixels[at + channel] = bust[from + channel];
        const [aside, along] = [Math.min(x, w - 1 - x) + 0.5, Math.min(y, h - 1 - y) + 0.5];
        pixels[at + 3] = bust[from + 3] * faded(aside, fade.sides) * faded(along, fade.ends);
      }
    await writeFile(join(to, `${name}.g1t`), made);
  }
}
