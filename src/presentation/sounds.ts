import type { Skillset, Status } from "../tactics/abilities.ts";

/** The music, by what it is for. `Audio/Music/<name>.track` is made of ETERNA's by `tools/sounds.mjs`. */
export type Track = "battle" | "victory" | "defeat";

/** A sound of an ability, by its name in ETERNA's banks, and the update of its motion it begins at. */
export type Cue = { at: number; sound: string };
type Cues = { sounds: readonly Cue[]; says?: readonly Cue[] };

const cue = (at: number, sound: string): Cue => ({ at, sound });

/**
 * What is heard as an ability is used, over the blows as they land. The sounds and their times are those that ETERNA
 * keeps with each motion. The words of a hero are those kept beside them; what an attack is called out with varies.
 */
export const heard: Record<string, Cues> = {
  attack: { sounds: [cue(1, "shantotto_br"), cue(21, "se_battle_magic_brv_shot")] },
  aero: { sounds: [cue(1, "se_shantotto_aero_a")], says: [cue(1, "shantotto_voice_ability_04")] },
  bio: { sounds: [cue(1, "shantotto_bio")], says: [cue(1, "shantotto_voice_ability_03")] },
  malison: { sounds: [cue(1, "shantotto_dibainmarisan")], says: [cue(1, "shantotto_voice_ability_01")] },
  weak: { sounds: [cue(1, "se_p_ele1000_ability70")], says: [cue(1, "voice_Shantotto_132")] },
  scythe: { sounds: [cue(1, "se_p_ele1000_survation_size")], says: [cue(1, "Shantotto_085_086")] },
  vidohunir: {
    sounds: [cue(1, "se_p_ele1000_visofnir")],
    says: [cue(1, "Shantotto_107"), cue(362, "Shantotto_112")],
  },
  "ramza-attack": { sounds: [cue(1, "ramza_br")] },
  shout: { sounds: [cue(1, "ramza_shout")], says: [cue(1, "ramza_voice_ability_04")] },
  galvanize: { sounds: [cue(1, "ramza_ouen")], says: [cue(1, "ramza_voice_ability_02")] },
  enervate: { sounds: [cue(1, "ramza_t_break")], says: [cue(1, "ramza_voice_ability_01")] },
  "attack-up": { sounds: [cue(1, "se_p_tac1000_ability70")], says: [cue(1, "ramza_voice_ability_03")] },
  icebrand: { sounds: [cue(1, "se_p_tac1000_winter_storm")], says: [cue(1, "Ramza_077_120_086")] },
  ultima: { sounds: [cue(1, "se_p_tac1000_altema")], says: [cue(1, "Ramza_070_027_087")] },
  "agrias-attack": { sounds: [cue(1, "se_p_tac1010_brv")] },
  pride: { sounds: [cue(1, "se_p_tac1010_honor_of_knight")], says: [cue(1, "Agrias_042")] },
  judgment: { sounds: [cue(30, "se_p_tac1010_Stasis_Sword")], says: [cue(1, "Agrias_031")] },
  // Its sound begins with the motion before this one, which is not shown: it is ahead by `lead` of its show.
  hallowed: { sounds: [cue(-42, "se_p_tac1010_Lightning_Stab")], says: [cue(-30, "Agrias_034")] },
  sure: { sounds: [cue(21, "se_p_tac1010_ability70")], says: [cue(1, "Agrias_043")] },
  ruination: { sounds: [cue(1, "se_p_tac1010_saint_light_exp")], says: [cue(1, "Agrias_035")] },
  "goblin-attack": { sounds: [cue(1, "goblin_br")] },
  strike: { sounds: [cue(1, "goblin_hp")], says: [cue(1, "goblin_voice_hp")] },
  laceration: { sounds: [cue(1, "skeleton_br")] },
  "blood-sword": { sounds: [cue(1, "skeleton_blood_sword")], says: [cue(1, "skeleton_voice_hp")] },
  brace: { sounds: [cue(1, "skeleton_stance")] },
  "giant-attack": { sounds: [cue(1, "irongiant_br")] },
  swing: { sounds: [cue(1, "irongiant_jump_attack")], says: [cue(1, "irongiant_voice_hp")] },
  haste: { sounds: [cue(1, "irongiant_haste")] },
  flurry: { sounds: [cue(1, "irongiant_hacking")], says: [cue(1, "irongiant_voice_berserk")] },
};
// Those that later battles add are heard as the ones they are shown as.
heard.miasma = heard["blood-sword"];
heard.blast = heard.strike;

/** What a unit says: one of them each time. */
type Voice = {
  attack: readonly string[];
  hurt: readonly string[];
  /** Hit hard. */
  reels: readonly string[];
  falls: readonly string[];
  /** As a battle starts, and as it is won. */
  starts?: readonly string[];
  wins?: readonly string[];
};
const numbered = (name: string, count: number) => Array.from({ length: count }, (_, index) => `${name}_0${index + 1}`);
const hero = (name: string, hurts: number): Voice => ({
  attack: numbered(`${name}_voice_brv`, 3),
  hurt: numbered(`${name}_voice_damage_s`, hurts),
  reels: numbered(`${name}_voice_damage_l`, 2),
  falls: [`${name}_voice_death`],
  starts: numbered(`${name}_voice_quest_start`, 2),
  wins: numbered(`${name}_voice_quest_clear`, 2),
});
const enemy = (name: string): Voice => ({
  attack: [`${name}_voice_br`],
  hurt: [`${name}_voice_damage_s`],
  reels: [`${name}_voice_damage_l`],
  falls: [`${name}_voice_death`],
});
export const voices: Record<Exclude<Skillset, "none">, Voice> = {
  ramza: hero("ramza", 3),
  shantotto: hero("shantotto", 2),
  agrias: {
    attack: ["Agrias_011", "Agrias_013", "Agrias_015"],
    hurt: ["Agrias_001", "Agrias_002", "Agrias_003"],
    reels: ["Agrias_004", "Agrias_005"],
    falls: ["Agrias_007"],
    starts: ["Agrias_049", "Agrias_051"],
    wins: ["Agrias_053", "Agrias_054"],
  },
  goblin: enemy("goblin"),
  skeleton: enemy("skeleton"),
  wraith: enemy("skeleton"),
  giant: enemy("irongiant"),
};

/** A blow as it lands: one of a quick run, a common one, and the great one that an ability ends on. */
const blows = (of: string) => ({
  small: `se_battle_${of}_smallhit`,
  common: `se_battle_${of}_brv_hit`,
  great: `se_battle_${of}_hp_hit`,
});
export const landing = { sword: blows("slash"), magic: blows("magic") };

/** A fall, and the update of its motion it is heard at. */
export const falling = { party: cue(50, "se_battle_player_death"), enemy: cue(6, "se_battle_enemy_death") };
export const recovers = "se_battle_recovery";
/** What comes over one whom something bad is put on. */
export const suffering = (status: Status) =>
  status === "poison" || status === "paralyze"
    ? { poison: "se_battle_poison", paralyze: "se_battle_paralysis" }[status]
    : "se_battle_status_down";

/** ETERNA has no footsteps. These are the first of its steps through water, and its falls, small and large. */
export const steps = { water: "splash", lands: "se_battle_fall_s", heavy: "se_battle_fall_l" };

/** The interface's: ETERNA's own for a choice and for going back, and a softer one for what is only looked at. */
export const taps = { yes: "se_cmn_system02", no: "se_cmn_system03", look: "se_cmn_page" };

/** All that a battle may play. */
export const allSounds = (): string[] => {
  const all = [
    ...Object.values(heard).flatMap(({ sounds, says = [] }) => [...sounds, ...says].map(({ sound }) => sound)),
    ...Object.values(voices).flatMap((voice) => Object.values(voice).flat()),
    ...Object.values(landing).flatMap((each) => Object.values(each)),
    ...Object.values(falling).map(({ sound }) => sound),
    recovers,
    ...(["poison", "paralyze", "malison"] as const).map(suffering),
    ...Object.values(steps),
    ...Object.values(taps),
  ];
  return [...new Set(all)];
};
