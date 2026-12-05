// Merge of the `scenes` / `thresholds` exports of the fixture modules (contract: README "Fixture contract"). Plain TS: runs in Vite and in Playwright's Node process.
import type { Scene } from "./scene.ts";
import type { Threshold } from "./thresholds.ts";

export type Fixture = { scenes?: Record<string, Scene>; thresholds?: Record<string, Threshold> };

/** Merges the `field` maps of the fixture modules; a name that two files define throws. */
export function merge<T>(modules: Record<string, Fixture>, field: "scenes" | "thresholds"): Record<string, T> {
  const out: Record<string, T> = {};
  const from: Record<string, string> = {};
  for (const [file, mod] of Object.entries(modules)) {
    for (const [name, value] of Object.entries((mod[field] ?? {}) as Record<string, T>)) {
      if (name in out) throw new Error(`duplicate ${field === "scenes" ? "scene" : "threshold"} "${name}": ${from[name]} and ${file}`);
      out[name] = value;
      from[name] = file;
    }
  }
  return out;
}
