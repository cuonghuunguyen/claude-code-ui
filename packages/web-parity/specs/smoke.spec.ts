// @module-tag user-visible
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { expect, test } from "@playwright/test";
import { openScene, shoot } from "../harness/shoot.ts";

test("empty app", async ({ page }) => {
  await shoot(page, "empty", { theme: "light", viewport: "desktop", allowStubs: true });
});

for (const theme of ["light", "dark"] as const) {
  // Custom properties of :root must be identical in both builds: the react project writes the file, the svelte project compares.
  test(`tokens ${theme}`, async ({ page }, info) => {
    await openScene(page, "empty", { theme, allowStubs: true });
    const tokens = await page.evaluate(() => {
      const out: Record<string, string> = {};
      const cs = getComputedStyle(document.documentElement);
      for (const sheet of Array.from(document.styleSheets)) {
        let rules: CSSRuleList;
        try { rules = sheet.cssRules; } catch { continue; }
        const walk = (list: CSSRuleList) => {
          for (const r of Array.from(list)) {
            // Tailwind emits `@layer theme` and `:root, :host` variables, `--color-*` aliases of tokens.css and `--tw-*` internals only for utilities the page uses: content-dependent, not tokens.
            if (r instanceof CSSLayerBlockRule && r.name === "theme") continue;
            if (r instanceof CSSStyleRule && !r.selectorText.includes(":host")) for (const p of Array.from(r.style)) if (p.startsWith("--") && !p.startsWith("--tw-") && !p.startsWith("--color-")) out[p] = "";
            if ("cssRules" in r) walk((r as CSSGroupingRule).cssRules);
          }
        };
        walk(rules);
      }
      for (const p of Object.keys(out)) out[p] = cs.getPropertyValue(p).trim();
      for (const p of Object.keys(out)) if (!out[p]) delete out[p];
      return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
    });
    const text = `${JSON.stringify(tokens, null, 2)}\n`;
    expect(Object.keys(tokens).length).toBeGreaterThan(20);
    const path = info.snapshotPath(`tokens-${theme}.json`);
    if (info.project.name === "react") {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text);
    } else {
      expect(text).toBe(readFileSync(path, "utf8"));
    }
  });
}
