// @module-tag user-visible
// Ported from packages/web/src/retry-row.test.tsx by scripts/codemods/react-test-to-svelte.ts.
// The retry line (GH-683): the reason, a countdown to the next try, a quiet announcement for screen readers.
import { act, createRoot } from "@/lib/test-root.svelte.ts";
import { existsSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RetryRow from "./retry-row.svelte";
import { retryCountdown, retryTime } from "@web/retry-countdown.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let el: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const NOW = 1_700_000_000_000;
const show = (retry: { attempt: number; message: string; next?: number; action?: { label: string; link: string; title?: string } }) => act(() => root.render(RetryRow, { retry: retry }));
const countdown = () => el.querySelector('[data-testid="retry-countdown"]')!.textContent;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
});
afterEach(() => {
  act(() => root.unmount());
  el.remove();
  vi.useRealTimers();
});

describe("RetryRow", () => {
  

  

  it("minutes and hours format", () => {
    expect(retryTime(4)).toBe("4s");
    expect(retryTime(65)).toBe("1m 05s");
    expect(retryTime(3720)).toBe("1h 02m");
    show({ attempt: 1, message: "x", next: NOW + 65_000 });
    expect(countdown()).toBe("Retrying in 1m 05s · attempt 1");
  });

  

  

  it("the action link uses the info token, which has 4.5:1 contrast on the background in light and dark; 44 px below md and a focus ring stay", () => {
    show({ attempt: 1, message: "m", action: { label: "subscribe", link: "https://opencode.ai/go" } });
    const cls = el.querySelector("a")!.className.split(/\s+/);
    expect(cls).toContain("text-info");
    expect(cls).not.toContain("text-primary");
    expect(cls).toEqual(expect.arrayContaining(["min-h-11", "md:min-h-0", "focus-visible:ring-2", "focus-visible:ring-ring"]));
    const css = readFileSync(["packages/web/src/tokens.css", "src/tokens.css"].find((f) => existsSync(f))!, "utf8");
    const block = (sel: RegExp) => css.match(sel)![1]!;
    const tok = (b: string, name: string) => b.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`))![1]!;
    const lum = (h: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const ratio = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    const light = block(/:root\s*\{([^}]*--info:[^}]*)\}/);
    const dark = block(/\.dark\s*\{([^}]*--info:[^}]*)\}/);
    expect(ratio(tok(light, "info"), tok(light, "background"))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(tok(dark, "info"), tok(dark, "background"))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(tok(dark, "info"), "#161616")).toBeGreaterThanOrEqual(4.5); // card / prompt surface of the dark theme
  });
});
