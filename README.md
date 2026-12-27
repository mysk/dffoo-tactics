# DFFOO Tactics

A turn-based tactics game in the browser, in the style of Final Fantasy Tactics, with the characters of Dissidia Final
Fantasy Opera Omnia. Lead Ramza, Agrias and Shantotto against two goblins, a skeleton and an Iron Giant.

**[Play it](https://mysk.github.io/dffoo-tactics/)**

![The title screen](docs/title.jpg)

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

## Running it locally

This repository holds the built game, made with the Memoria engine. It has to be served over HTTP, as browsers won't load
it from a file:

```sh
npx serve
```

It needs a browser with WebGL 2.

## Credits

An unofficial fan project, not affiliated with or endorsed by Square Enix. Final Fantasy, Dissidia Final Fantasy Opera
Omnia and their characters, art, music and voices belong to Square Enix.
