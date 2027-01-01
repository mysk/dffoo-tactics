// The battles in the order they are fought, and what is new in each. Nothing here draws.

export type Level = {
  /** The scene it is fought in, whose map has the same name. */
  id: string;
  name: string;
  /** What the loading screen says of it. */
  tips: readonly string[];
  /** The party has an EX gauge. */
  ex?: boolean;
  /** The first gauge each of the party fills is a Burst. */
  burst?: boolean;
  /** What the orb of whoever bears one starts at. */
  orb?: number;
};

export const levels: readonly Level[] = [
  {
    id: "green-field",
    name: "Green Field",
    tips: [
      "Strike from behind for 25% more damage, or from the side for 10% more.",
      "Higher ground helps: each step above your target adds 4% damage.",
      "Goblins are weak to wind. Try Shantotto's Aero.",
      "The skeleton is weak to holy. Try Agrias's Hallowed Bolt.",
      "The Iron Giant is weak to ice. Try Ramza's Icebrand.",
      "Icebrand sets back the turns of everyone it strikes.",
      "What you see while aiming is exactly what will happen.",
    ],
  },
  {
    id: "hillside-road",
    name: "Hillside Road",
    tips: [
      "Scouts are quick and go a long way. Keep Shantotto behind the knights.",
      "A foe cannot pass through one of yours: stand in the road.",
      "Hold the high ground and make them come up to you.",
    ],
  },
  {
    id: "marsh-crossing",
    name: "Marsh Crossing",
    tips: [
      "An armoured foe takes half from plain blows. Strike it with an element.",
      "A warded foe takes half from elements. Strike it with a plain blow.",
      "Wading costs a step more. Fight from the dry ground.",
      "Look at a foe to see what it resists.",
    ],
  },
  {
    id: "volcanic-cave",
    name: "Volcanic Cave",
    tips: [
      "A sapper's fuse is lit by the first blow it takes. Three of its turns later it goes off.",
      "A sapper that goes off strikes everyone beside it, its own side too.",
      "Fell a lit sapper, or walk away from it.",
      "Icebrand puts off a sapper's turns, and so its fuse.",
    ],
  },
  {
    id: "ruined-aqueduct",
    name: "Ruined Aqueduct",
    tips: [
      "Harriers fly: no cliff, no water and none of yours stands in their way.",
      "A wraith's Miasma poisons everyone near its target. Stand apart.",
      "Poison takes a tenth of your HP each turn. End the battle before it does.",
    ],
  },
  {
    id: "crystal-sanctum",
    name: "Crystal Sanctum",
    tips: [
      "Each ability fills the EX gauge by a quarter, and each blow taken by a tenth.",
      "With a full gauge, the next ability that does damage does half as much again.",
      "Save a full gauge for a weakness, a back, or several foes at once.",
    ],
  },
  {
    id: "night-ramparts",
    name: "Night Ramparts",
    tips: [
      "The Iron Colossus strikes back at once as it falls to half its HP, and again at a fifth.",
      "Take it past half with one great blow, from as far off as you can.",
      "The Reaper is slow and strikes very hard. Do not let it reach you.",
    ],
  },
  {
    id: "dimensions-end",
    name: "Dimension's End",
    tips: [
      "The Warden's orb falls by one after each of your turns, and rises by two for a blow from its side or back, or on its weakness.",
      "At zero the Warden rages: it strikes harder and its turns come sooner.",
      "Its guards come back while it stands. Go for the Warden.",
      "The first EX gauge each of you fills is a Burst: two and a half times the damage.",
    ],
  },
].map((level, index) => ({
  ...level,
  // Later battles keep what earlier ones brought.
  ex: index >= 5,
  burst: index >= 7,
  orb: index >= 7 ? 4 : undefined,
}));

export const levelOf = (id: string): Level | undefined => levels.find((level) => level.id === id);
/** The battle that follows one, or nothing after the last. */
export const levelAfter = (id: string): Level | undefined => levels[levels.findIndex((level) => level.id === id) + 1];

/** How far the EX gauge goes, what an ability and a blow taken fill of it, and what a full one is worth. */
export const exFull = 100;
export const exGains = { acts: 25, hurt: 10 };
export const exBoost = { ex: 1.5, burst: 2.5 };
/** What an EX gauge is after its bearer has used an ability, and whether that ability spent it. */
export function exAfter(ex: number, boosted: boolean, damaging: boolean): { ex: number; spent: boolean } {
  if (boosted && damaging) return { ex: 0, spent: true };
  return { ex: Math.min(exFull, ex + exGains.acts), spent: false };
}

/** The shares of its HP at which a wrathful unit strikes back, and how many of them a loss has taken it past. */
export const wrathAt = [0.5, 0.2] as const;
export const wrathsPassed = (hp: number, maxHp: number) => wrathAt.filter((share) => hp <= maxHp * share).length;

/** The turns of its own a lit fuse lasts, and the turns of anyone's a fallen guard is away. */
export const fuseTurns = 3;
export const returnsAfter = 9;

/** The most an orb holds, and what it is after a turn of the party's: `met` where its bearer was struck as it asks. */
export const orbMost = 6;
export const orbAfter = (count: number, met: boolean) => (met ? Math.min(orbMost, count + 2) : count) - 1;
