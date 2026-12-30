// What this game brings to Memoria's importing: music that plays its beginning once and then goes round.
// A `.track` is a line of JSON, which gives the part that goes round in seconds, and then the sound in AAC.

export const packTrack = (sound, { start, end }) =>
  Buffer.concat([Buffer.from(`${JSON.stringify({ start, end })}\n`), sound]);

const trackImporter = {
  id: "dffoo-tactics.track",
  version: 1,
  kind: "audio",
  extensions: ["track"],
  async import({ bytes }) {
    const line = bytes.indexOf(10);
    const loop = JSON.parse(new TextDecoder().decode(bytes.subarray(0, line)));
    if (!(loop.start >= 0 && loop.end > loop.start)) throw new Error("it does not say what part of it goes round.");
    const sound = bytes.slice(line + 1);
    return { files: [{ name: "track.m4a", kind: "audio", type: "audio/mp4", bytes: sound, loop }], notes: [] };
  },
};

export const importers = () => [trackImporter];
