import { openResource } from "@memoriaengine/formats/content";
import { loadEffectSocketModels } from "@memoriaengine/formats/xf1g";
import { effectSockets } from "./actions.ts";

type Read = (name: string) => Promise<{ bytes: Uint8Array }>;
type Sockets = Parameters<typeof loadEffectSocketModels>[1];

/**
 * The models an effect holds, some of which are solid: the blade of a scythe, the core of a bolt. The engine takes
 * only those that are drawn blended. A model's solid parts and its blended ones are listed by their two counts
 * before the first shader's name, so a solid one is handed over as blended, and then set to be drawn as it is.
 */
export async function loadHeldModels(read: Read, sockets: Sockets) {
  const solid = new Set<string>();
  const open = async (name: string) => {
    if (name.endsWith(".dz")) return read(name);
    const { bytes: placed } = await openResource(`${name}.dz`, (await read(`${name}.dz`)).bytes);
    const bytes = Uint8Array.from(placed);
    const view = new DataView(bytes.buffer);
    for (let at = 24; at < bytes.length - 4; at += 4) {
      if (String.fromCharCode(...bytes.subarray(at, at + 4)) !== "STD-") continue;
      if (view.getUint32(at - 24, true) !== 1 || view.getUint32(at - 20, true) !== 0) continue;
      view.setUint32(at - 24, 0, true);
      view.setUint32(at - 20, 1, true);
      solid.add(name);
    }
    return { bytes };
  };
  const files = (variant: number) => {
    const { model, texture } = effectSockets.files(variant);
    return { model: model.replace(/\.dz$/, ""), texture };
  };
  const models = await loadEffectSocketModels(open, sockets, files);
  for (const { modelVariant } of sockets) {
    const key = `effect-socket/${modelVariant}`;
    const material = models.materials.get(key);
    if (material && solid.has(files(modelVariant).model))
      models.materials.set(key, { ...material, opaque: true, depthWrite: true });
  }
  return models;
}
