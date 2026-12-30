import { Script } from "@memoriaengine/runtime/scripts";

/** Holds nothing, so that the game is up at once and the loading screen with it. The battle is loaded under that. */
export class Start extends Script {
  static label = "Start";
  static target = "scene" as const;

  battle = "green-field";

  onStart() {
    // The loading screen is made of the project's content. A scene's scripts start again as that opens.
    if (this.game.library) this.game.loadScene(this.battle);
  }
}
