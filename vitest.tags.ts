// Test tags (docs/testing.md › Tags). vitest.config.ts declares them; an undeclared tag fails the run (strictTags, the default).
import { globSync, readFileSync } from "node:fs";

export const KEEP_TAGS = ["user-visible", "regression", "contract"] as const;

export const TAGS = [
  { name: "user-visible", description: "Keep group: if it breaks, a user sees wrong output, loses work, or is blocked." },
  { name: "regression", description: "Keep group: reproduces a fixed bug (issue labelled bug, or added by a fix commit)." },
  { name: "contract", description: "Keep group: pins a boundary between packages (wire shapes, adapter parsing of recorded fixtures)." },
  { name: "slow", description: "Speed: a file that takes long in a full run; a dev run may skip it with --tags-filter='!slow'." },
  { name: "smoke", description: "Speed: a fast check of a critical journey's core; --tags-filter=smoke runs only these." },
];

const keep = KEEP_TAGS.join("|");
// File level: the comment form vitest reads (`// @module-tag x` or a JSDoc line `* @module-tag x`).
const FILE_TAG = new RegExp(`(?://|\\*)\\s*@module-tag\\s+(?:${keep})\\b`);
// Describe or test level: `{ tags: ["contract"] }`. Only proves that one exists; `npm run test:untagged` lists every untagged test.
const OPTION_TAG = new RegExp(`tags:\\s*\\[[^\\]]*["'](?:${keep})["']`);

/** Test files (relative to `root`) with no keep tag at file level and none on a describe or test. */
export function untaggedFiles(patterns: string[], root: string): string[] {
  return patterns
    .flatMap((p) => globSync(p, { cwd: root, exclude: (f) => f.includes("node_modules") }))
    .filter((f) => {
      const code = readFileSync(`${root}/${f}`, "utf8");
      return !FILE_TAG.test(code) && !OPTION_TAG.test(code);
    })
    .sort();
}
