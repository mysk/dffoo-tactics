# DFFOO Tactics

A turn-based tactics game in the browser, in the style of Final Fantasy Tactics, with the characters of Dissidia Final
Fantasy Opera Omnia. Lead Ramza, Agrias and Shantotto against two goblins, a skeleton and an Iron Giant.

**[Play it](https://mysk.github.io/dffoo-tactics/)**

![A battle on the green field](docs/battle.jpg)

## How to play

On its turn a unit can move once and act once, in either order. Then choose which way it faces, which ends the turn.

- Attacks from the side do 10% more damage, and from behind 25% more.
- Higher ground adds damage, and lower ground takes it away.
- Goblins are weak to wind, the skeleton to holy and the Iron Giant to ice.
- What you see while aiming is what will happen.

## Controls

| Control                                   | What it does                      |
| ----------------------------------------- | --------------------------------- |
| Tap a blue tile                           | Move there                        |
| Tap a unit, or its face in the turn order | Show its card and where it can go |
| Up, Down, then Enter or Space             | Go through the menu and choose    |
| Escape or Backspace                       | Go back, or undo the move         |
| Q, E, or drag                             | Turn the camera                   |
| R, F                                      | Raise or lower the camera         |
| Wheel                                     | Zoom                              |
| M                                         | Turn the sound off or on          |

## Developing it

This repository holds the game's source and, at its root, the build that GitHub Pages serves. The game is made with
[Memoria](https://github.com/memoriaengine/memoria) 0.10.0 and its [formats](https://github.com/memoriaengine/formats)
plugins, which are linked from checkouts beside this folder: `../memoria`, with its packages built, and
`../memoria-formats`. It needs Node 24, pnpm, and a browser with WebGL 2.

```sh
pnpm install --ignore-workspace
npm run provision   # copies 109 files out of ETERNA's Assets and makes the HUD's own pictures and the sounds from it; ETERNA_ASSETS names another place
npm run play        # builds, then opens the game in a window of its own (Chrome or Edge), with sound from the start
npm start           # the same without building
npm run serve       # only serves the last build, on http://localhost:5196, for any browser
npm run edit        # opens the project in Memoria Editor
```

`npm run provision` reads ETERNA's assets from `../eterna-game/Assets`. `Assets/` is ignored by Git: the files are
Square Enix's and are not kept as source. `npm test` checks the rules, `npm run typecheck` the types and
`npm run check` the project, with the browser `npx memoria browser` installs.

A build stands in the middle of its page at 1280 × 720, however it is made (`src/presentation/page.css`).

### Publishing

```sh
npm run site
```

builds into `Builds/Web` and puts that build at the root, in place of the one before: `index.html`, `sw.js`,
`manifest.webmanifest`, `icon.png`, `build.json`, `app/` and `content/` (`tools/site.mjs`). Commit and push them to
publish. Nothing else at the root is part of the site.

### In Memoria's Editor

`npm run edit` opens `dffoo-tactics.project.json`. Play runs the game itself, scripts and all. A unit starts on the
tile its **Unit** component names, not where its Transform is.

## Combat

A turn has one move and one action, in either order. Damage is the user's Power times that of the ability, and:

- 10% more from the side and 25% more from behind;
- 4% more for each h above the target, or less for each below, up to 20%;
- 50% more on a weakness, or 100% more under Weak Damage Up. Goblins are weak to wind;
- 25% more on a target under Divine Malison, and 20% more under Enervate. The two add up;
- more by what its user is under, which adds up too: Shout 30%, Attack Up 20%, Bravery (Knight's Pride) 20%,
  Galvanize 15%, Debuff Success Up 15%.

Icebrand takes 40 CT from those it strikes, so their turns come later. Judgment Blade paralyses, which costs a turn,
while Agrias has Debuff Success Up: in the original that is a chance.

Enemies have abilities too:

|            |                                                                                              |
| ---------- | -------------------------------------------------------------------------------------------- |
| Goblin     | Attack; Strike, a leap at a foe within 2 tiles                                               |
| Skeleton   | Laceration; Blood Sword, which heals it for half of the damage; Brace, 40% less damage taken |
| Iron Giant | Attack; Leaping Swing, up to 3 tiles away; Flurry, all beside its target; Haste              |

Each turn an enemy weighs every place it can get to and all it can do there, and takes what does the most or fells
someone (`plan` in `abilities.ts`). Where it can reach no one it comes nearer.

There is no chance in it, so the numbers shown while aiming are what happens. Everyone gains 4 MP as their turn
begins, and poison takes a tenth of a unit's HP. The battle ends once one side has fallen.

What a unit is under shows over its head with ETERNA's own icons. The ring under the feet of whoever's turn it is, is
ETERNA's too.

## Battles

There are eight, one after another. Winning one opens the next, and the game starts again from the last one reached
(it is kept in the browser's storage). After the eighth it goes back to the first.

|     | Battle         | What is new                                                                                      |
| --- | -------------- | ------------------------------------------------------------------------------------------------ |
| 1   | Green Field    | The first battle                                                                                 |
| 2   | Hillside Road  | Scouts: quick goblins that come round the sides                                                  |
| 3   | Marsh Crossing | Resistance: warded goblins take half from the elements, armoured skeletons half from blows       |
| 4   | Volcanic Cave  | Sappers: once hurt a fuse burns for 3 of their turns, then they blast every tile beside them     |
| 5   | Ruined Aqueduct     | Harriers: they fly, so water, heights and units in the way do not slow them                      |
| 6   | Crystal Sanctum   | EX: a gauge fills as a unit acts (25) and is hurt (10). Full, its next ability does 50% more     |
| 7   | Night Ramparts     | Wrath: the Iron Colossus strikes back as it passes half and a fifth of its HP                    |
| 8   | Dimension's End     | The orb, Guards that come back, and Burst: there a full gauge makes the next ability do 150% more |

At Dimension's End the Warden's orb goes down by one after each turn of the party's and up by two after a turn in which it
was struck on its weakness, from the side or from behind. At nothing the Warden rages: Shout, Haste and a turn at
once. Guards that fell come back at their posts with half their HP nine turns later, for as long as another enemy
stands.

The party gains 5% HP and Power for each battle after the first, and the enemies 10%. How hard this makes each battle
has not been tried by playing them through.

- `src/tactics/levels.ts`: the order of the battles, their names and tips, and the numbers of the rules above.
- `Config/levels.json`: who is in battles 2 to 8 and where. A `kind` is one of the first battle's units with some of
  its `unit` properties changed, so another character is put in by adding a kind and naming it in a battle.
- `npm run levels` writes `Scenes/<battle>.scene.json` from that and from the first battle's scene, and lists them in
  the project (`tools/levels.mjs`). Do not edit those scenes by hand; the first battle's is the one to edit.
- `Config/Maps/<battle>.json`: each battle's field. Its `mood` is what the field's light is multiplied by (red, green, blue) and whether the
  meadow's weather is over it: the cave is red, the ramparts are in the dark. The ground and the scenery are the
  meadow's in every battle.

For now a **Skip battle** button under the camera's goes to the next battle as if this one were won. It is temporary:
to take it out, remove the `skip` panel from `Scenes/green-field.scene.json`, run `npm run levels`, and remove
`screen.on("skip", …)` from `Scripts/field.ts`.

`memoria play` has commands for trying them: `Go to battle(number)`, `Win the battle`, `Lose the battle`,
`Hurt enemies(share, named)` and `Settle`, which waits and keeps the way the unit faces. In it the game only goes on
between its `--steps`, so give many short ones (`--steps 10`) and not one long one.

## Where things are

- `Config/Maps/green-field.json`: the field, as rows of heights, ground, ramps and scenery. A `.` in the ground is
  where the field does not reach, so it may have any outline. Scenery off it is only to be seen, and `beyond` leads
  the stream and the track away from it.
- `Scenes/green-field.scene.json`: the units, with their `unit` component (side, tile, Move, Jump, Speed,
  HP, MP, Power, weakness, abilities, gait), and the HUD.
- `src/tactics/`: the rules. They draw nothing, and are what `tests/` covers. `abilities.ts` holds each
  ability's range, cost, power and what it leaves.
- `src/presentation/`: the board, the camera and how units move.
  - `litFrame.ts` and `frameShaders.ts`: the scene is drawn into a picture, and once more from the sun for its
    shadows. `lightFragment` holds how strong the sun, the shade, the clouds and the haze are.
  - `land.ts`: the land the field lies in, which goes on from its edges. A thin line shows where the field ends while
    a move is chosen.
  - `weather.ts`: ETERNA's woodland weather (effect 119): columns of light, and a gust of leaves every half minute.
  - `sun.ts`: where the sun stands. `grass.ts`: the blades and the wind. `life.ts`: pollen, leaves, butterflies,
    birds, and what feet stir up.
  - `actions.ts`: how each ability is shown: its motion, effects, bolts and blows, by the update they come at.
    `actionPlayer.ts` plays them.
  - `director.ts`: the camera during an ability, by the `shots` of its show: the one who acts first, then those
    struck. Where a hill, a tree or a unit is in the way it takes the shot from the other side, or higher.
- `Scripts/field.ts`: the turns, joining the two.
- `Scenes/start.scene.json`: where the game starts. It is empty, so the loading screen is up at once, and it opens the battle.

## The interface

It is made of ETERNA's own pieces: its turn strip, plates, frames, target ring and digits. Whoever's turn it is stands at
the lower left, and whom they aim at, or whoever is looked at, at the lower right. Between them is the ability and what
it would do. Others it would strike have a plate over their heads.

The layout is the scene's `interface`, and `Scripts/field.ts` binds what it shows. `src/presentation/menu.ts` is the menu
and the list of abilities, which shows seven and scrolls. Its buttons are blue for what a unit may do, green to confirm and
orange to go back.

The title is part of the loading screen and stands over it, with the battle loading behind, until it is tapped. That tap is
also what lets a browser play sound. Its picture is `Art/Loading/title.jpg`. A scene played on its own in the Editor has none.

The loading screen is `Interfaces/loading.prefab.json`, which `Scripts/loading.ts` shows. It stays until the battle is loaded
and has been drawn for 20 updates, and no turn begins before it has lifted. Its pictures are those in `Art/Loading`, and
its tips are in `src/presentation/loading.ts`. A battle ends with ETERNA's own words for it and then a window, which
`src/presentation/ending.ts` times.

ETERNA has large portraits and turn strip pictures of its heroes alone. Those of the enemies are made from the drawings in
`Art/Enemies` by `tools/enemyPictures.mjs`, which says what of each is shown, in the frame the heroes' pictures share.

The battle sheet holds 612 pages, which the engine would expand whole for each one it takes: that kept the HUD away for six
seconds. `npm run provision` writes `battle.g1t` with only the pages the scenes name (`tools/battleSheet.mjs`), so run it
again after naming another.

## Sound

All of it is ETERNA's. `npm run provision` takes the 120 sounds and three pieces of music that the game plays out of its banks
(`tools/sounds.mjs`), with the vgmstream and FFmpeg in `eterna-game/tools`.

- `src/presentation/sounds.ts` says what each ability, voice, blow, fall and button sounds like. The sounds of abilities and
  the updates they begin at are those ETERNA keeps with each motion (`EffAttachData`); those of enemies are matched by name.
- `src/presentation/soundscape.ts` plays them, and holds how loud each kind is (`gains`).
- The music is Final Fantasy Tactics' battle (BGM069), its victory (BGM417) and the lost battle (BGM014). A `.track` is an AAC file
  with the part of it that goes round, which `tools/importers.mjs` gives to Memoria. To change the music, name another bank in
  `tracks` and run `npm run provision`.
- The music begins with the title. A browser tab plays nothing until the page is touched, so there it begins as the title is
  tapped; the window `npm run play` opens is let sound from the start.
- ETERNA has no footsteps. Only steps in water, landings and the Iron Giant's tread are heard.

## Motions

The archives do not name their motions. These were found by measuring the feet:

|               | Start | Loop | Stop |
| ------------- | ----- | ---- | ---- |
| Walk (heroes) | 129   | 130  | 131  |
| Run (heroes)  | 132   | 133  | 134  |

Record 0 is the battle stance and 128 a calmer one. Record 1 is **not** a walk. The goblin has no looping walk at all: its gait is
made from the legs of record 81, played in reverse (see `gaits` in `src/presentation/unitView.ts`).

What a unit does as it is hit is 80, or 87 for a hard blow. Heroes fall with 82 and lie with 83. An enemy falls with
86 and goes up in smoke (effect 42, or 205 for a large one). The abilities:

|           |                                                                                                                     |
| --------- | ------------------------------------------------------------------------------------------------------------------- |
| Ramza     | Attack 30, Galvanize 50, Enervate 51, Shout 53, Attack Up 54, Icebrand 55, Ultima 56                                |
| Agrias    | Attack 30, Knight's Pride 50, Judgment Blade 51, Hallowed Bolt 53, Debuff Success Attack Up 54, Divine Ruination 55 |
| Shantotto | Attack 30, Bio 52, Aero 54, Divine Malison 56, Weak Damage Up 59, Salvation Scythe 71, Vidohunir 72                 |

An ability that dims leaves the characters lit and darkens the scenery alone, as ETERNA does. The dimming lifts as the
camera goes to those struck.

Much of an effect is flat, made for a camera that always stands on one side of it. So those on the ground, on a body or on
those struck are turned to the camera as it goes round (`face` in `actionPlayer.ts`). Those on a weapon or in a hand go with it.

Two effects cannot be drawn by the engine yet. Judgment Blade's own (1367) is stood in for by Hallowed Bolt's crystals,
and the sword of ice of Icebrand (3279) by a light in Ramza's hand.
