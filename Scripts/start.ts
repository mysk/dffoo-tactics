import { Script } from "@memoriaengine/runtime/scripts";
import { progress, reached } from "../src/progress.ts";

/** Holds nothing, so that the game is up at once and the loading screen with it. The battle is loaded under that. */
export class Start extends Script {
  static label = "Start";
  static target = "scene" as const;

  onStart() {
    // The loading screen is made of the project's content. A scene's scripts start again as that opens.
    if (!this.game.library) return;
    // The battle the player had come to.
    progress.heading = reached(this.game.storage);
    this.game.loadScene(progress.heading);
  }
}
