import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { merge, type Fixture } from "./merge.ts";
// Every tolerated difference between React and Svelte: one entry, one mandatory reason. Default maxDiffPixelRatio is 0.
// Key = `thresholdKey` of shoot() (default: the PNG name without extension, then the scene name).
export type Threshold = {
  /** Why the Svelte render may differ. Mandatory. */
  reason: string;
  maxDiffPixelRatio?: number;
  /** CSS selectors masked in both builds. */
  mask?: string[];
};

export const DEFAULT_MAX_DIFF_PIXEL_RATIO = 0;

/** Harness-level entries; fixtures add theirs through their `thresholds` export (merged by name, a duplicate throws). */
const OWN: Record<string, Threshold> = {};

const FIXTURES = fileURLToPath(new URL("../fixtures/", import.meta.url));
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith(".ts") && !e.name.endsWith(".d.ts") ? [join(dir, e.name)] : []));

let loaded: Promise<Record<string, Threshold>> | undefined;
/** Harness entries plus the `thresholds` export of every fixture file (Node side of the contract in scenes.ts). Each needs a reason. */
export function loadThresholds(): Promise<Record<string, Threshold>> {
  loaded ??= (async () => {
    const modules: Record<string, Fixture> = { "harness/thresholds.ts": { thresholds: OWN } };
    for (const f of files(FIXTURES).sort()) modules[relative(FIXTURES, f)] = (await import(pathToFileURL(f).href)) as Fixture;
    const all = merge<Threshold>(modules, "thresholds");
    for (const [k, v] of Object.entries(all)) if (!v.reason?.trim()) throw new Error(`threshold "${k}" has no reason`);
    return all;
  })();
  return loaded;
}

export async function thresholdFor(...keys: string[]): Promise<Threshold | undefined> {
  const all = await loadThresholds();
  for (const k of keys) if (all[k]) return all[k];
}
