import type { RuntimeExtension } from "@memoriaengine/runtime";
import type { ScriptScene } from "@memoriaengine/scripting";

export const scriptDefinitions: ReadonlyMap<string, object>;
export function runtimeExtensions(): RuntimeExtension[];
export function resolveScriptPath(path: string): string;
export function previewScene(scene: ScriptScene): ScriptScene | undefined;
