// @module-tag user-visible
// Contract of the addon part list (packages/protocol/src/addon-parts.ts): external addon themes select `[data-part="..."]`;
// a part renamed or removed in the UI, or a name missing from the list, breaks them silently.
import { readdirSync, readFileSync } from "node:fs";
import { PARTS } from "@claude-ui/protocol";
import { expect, it } from "vitest";

const dir = new URL(".", import.meta.url);
// The UI is the Svelte app: its components write `data-part="x"` `data-part={cond ? "x" : undefined}` or an attribute object entry.
const uiDir = new URL("../../web-svelte/src/", import.meta.url);
const sources = readdirSync(uiDir, { recursive: true }).map(String).filter((f) => /\.svelte$/.test(f));

/** Every name a source writes as `data-part="x"` `data-part={cond ? "x" : undefined}` or an attribute object entry. */
function used(): Set<string> {
  const names = new Set<string>();
  for (const f of sources) {
    const text = readFileSync(new URL(f, uiDir), "utf8");
    for (const m of text.matchAll(/data-part=(?:"([^"]+)"|\{([^}]*)\})/g)) {
      if (m[1]) names.add(m[1]);
      else for (const q of m[2]!.matchAll(/"([^"]+)"/g)) names.add(q[1]!);
    }
    // A part set through an attribute object: `"data-part": cond ? "x" : undefined,`.
    for (const m of text.matchAll(/"data-part":([^\n,]*)/g)) for (const q of m[1]!.matchAll(/"([^"]+)"/g)) names.add(q[1]!);
  }
  return names;
}

it("every data-part in the UI is a listed part", () => {
  const listed = new Set<string>(PARTS.map((x) => x.name));
  expect([...used()].filter((n) => !listed.has(n))).toEqual([]);
});

it("every listed part that is not deprecated is rendered", () => {
  const rendered = used();
  expect(PARTS.filter((x) => !x.deprecated && !rendered.has(x.name)).map((x) => x.name)).toEqual([]);
});

it("the built-in Neon CSS selects parts, not test hooks, for listed parts", () => {
  const css = readFileSync(new URL("tokens.css", dir), "utf8");
  const hooks = [...css.matchAll(/\[data-testid="([^"]+)"\]/g)].map((m) => m[1]!);
  const listed = new Set<string>(PARTS.map((x) => x.name));
  expect(hooks.filter((n) => listed.has(n))).toEqual([]);
});
