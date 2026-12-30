// Copies the few ETERNA assets this game uses into Assets/. ETERNA_ASSETS names another place to read them from.
import { copyFile, mkdir, readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { battleSheet, writeBattleSheet } from "./battleSheet.mjs";
import { writeEnemyPictures } from "./enemyPictures.mjs";
import { writeSounds } from "./sounds.mjs";

const here = fileURLToPath(new URL("../", import.meta.url));
const from = process.env.ETERNA_ASSETS ?? join(here, "../eterna-game/Assets");
const character = (id) =>
  ["CM_#.g1m.dz", "CT_#.g1t.dz", "MOT_#.bin.dz"].map((n) => `Characters/${id}/${n.replace("#", id)}`);
const weapon = (id) => [`Weapons/${id}/WM_${id}.g1m.dz`, `Weapons/${id}/WT_${id}.g1t.dz`];
const stage = (id) => [`Stages/${id}/${id}Model.bin.dz`, `Stages/${id}/${id}Model.g1t.dz`];

// The models some effects hold: what a scythe or a meteor is made of.
const held = (...ids) => ids.flatMap((id) => [`Enemies/${id}/EM_${id}.g1m.dz`, `Enemies/${id}/ET_${id}.g1t.dz`]);

const files = [
  ...["0114", "0400", "0081"].flatMap(character), // Ramza, Agrias, Shantotto
  ...["0003", "0057", "0004"].flatMap(character), // Goblin, Skeleton, Iron Giant
  ...["0252", "0573", "0110"].flatMap(weapon),
  ...["S000", "S005", "S007"].flatMap(stage), // prairie; track, trees and ruins; cliff earth
  "Stages/Shared/StageData.bin",
  "Stages/Shared/stg_env.bin",
  "Other/Archives/ActShadow.bin.dz",
  "Interface/Fonts/font_en.g1t.dz",
  "Interface/Fonts/font_en.g1t.dz.font.json",
  ...["00000114", "00000400", "00000081"].map((id) => `Textures/stl_chara_event_${id}.g1t.dz`),
  // The buttons of the menu and the camera, and the band behind a hint.
  ...["common_btn_back", "common_menu_btn_s"].map((name) => `Textures/${name}.g1t`),
  "Textures/common_btn_yesno_72nd.g1t",
  // The words a battle ends on, and the loading screen: its rail and its mark, which are movies of ETERNA's.
  ...["03_70", "03_72", "loading"].map((name) => `Textures/${name}.g1t`),
  "Textures/stl_loading_screen_parts.g1t.dz",
  ...["03_70", "03_72", "loading"].flatMap((name) => ["src", "tgt"].map((of) => `Interface/Movies/${name}_${of}.swf`)),
  // The heroes on the turn track.
  ...["00000114", "00000400", "00000081"].map((id) => `Textures/stl_chara_btl_ctb_${id}.g1t.dz`),
  ...["_EffCommon2_0", "_EffCommon2_1", "_EffCommon2_5", "_EffStg000", "_EffChr081", "_EffChr114", "_EffChr400"].map(
    (name) => `Effects/${name}.bin.dz`,
  ),
  ...["EffFix_friend_support", "EffFix_friend_support_WW"].map((name) => `Effects/${name}.bin.dz`),
  ...held("0051", "0052", "0490", "0491", "0492", "0493", "0494", "0495", "0496", "0497"),
  ...held("0064", "0065"), // the ring under whose turn it is
  ...held("0237", "0238", "0239"), // Agrias
  ...held("0675", "0676", "0677", "0678", "0679", "0680", "0681", "0682"), // Ramza
];
for (const file of files) {
  const to = join(here, "Assets", file);
  await mkdir(dirname(to), { recursive: true });
  await copyFile(join(from, file), to);
}
// The pictures of the loading screen, which are of the game itself.
const pictures = join(here, "Art/Loading");
await mkdir(join(here, "Assets/Interface/Loading"), { recursive: true });
for (const name of await readdir(pictures))
  await copyFile(join(pictures, name), join(here, "Assets/Interface/Loading", name));
const pages = await writeBattleSheet(
  join(from, "Interface/Atlases/btlstation_beta_v24.g1t.dz"),
  join(here, "Assets", battleSheet),
  join(here, "Scenes"),
);
await writeEnemyPictures(join(from, "Textures"), join(here, "Art/Enemies"), join(here, "Assets/Interface/Enemies"));
const sounds = await writeSounds(join(from, "Audio"), join(here, "Assets/Audio"));
console.log(`Copied ${files.length} assets from ${from}, ${pages} pages of its battle sheet and ${sounds} sounds`);
