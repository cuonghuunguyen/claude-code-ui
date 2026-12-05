// Scene registry for the browser entries (Vite), built from the fixtures. Contract (README "Fixture contract"): every file under fixtures/**/*.ts may export
//   `scenes: Record<string, Scene>`                scene name -> scene (the `?scene=` of scenes.html and the PNG name)
//   `thresholds?: Record<string, Threshold>`       tolerated differences, each with a mandatory `reason` (thresholds.ts, read by shoot() in Node)
// Names are global: a duplicate scene or threshold name across files throws. Adding a fixture needs no edit of the harness.
import type { Scene } from "./scene.ts";
import { merge, type Fixture } from "./merge.ts";

const modules = import.meta.glob<Fixture>("../fixtures/**/*.ts", { eager: true });

export const SCENES: Record<string, Scene> = merge<Scene>(modules, "scenes");
