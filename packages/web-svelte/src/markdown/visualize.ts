// Inline visualizations (GH-690): pure parts of packages/web/src/visualize-block.tsx for the Svelte components.

/** Longest `answer` text a frame may hand over. */
export const ANSWER_MAX = 2000;
/** A fence that is only an absolute .html path: the skill wrote the HTML with the Write tool, so the reply streams no HTML. */
export const FILE = /^(?:\/|[A-Za-z]:[\\/])[^\n]*\.html?$/;

/** The host tokens handed to the frame (a fixed list: the frame never reads the app). */
const VARS = ["--background", "--foreground", "--card", "--card-foreground", "--primary", "--primary-foreground", "--secondary", "--muted", "--muted-foreground", "--border", "--accent", "--ring", "--destructive", "--success", "--warning", "--info", "--radius", "--font-sans"];
/** `--chart-1..8`: series colours from the colour theme's syntax and status tokens, so each palette recolours the series; all reach 4.5:1 on the theme background. */
const CHART = ["--syntax-function", "--syntax-string", "--syntax-number", "--syntax-keyword", "--warning", "--syntax-variable", "--syntax-type", "--info"];
export const themeVars = () => {
  const cs = getComputedStyle(document.documentElement);
  const v = (n: string) => cs.getPropertyValue(n).trim();
  // --scheme feeds the frame's color-scheme: without it the frame keeps the light canvas in a dark app.
  const scheme = document.documentElement.classList.contains("dark") ? "dark" : "light";
  const pairs = [...VARS.map((n) => [n, v(n)] as const), ...CHART.map((n, i) => [`--chart-${i + 1}`, v(n)] as const)];
  return { ...Object.fromEntries(pairs.filter(([, x]) => x)), "--scheme": scheme };
};

/** A standalone page of the fragment: the current theme tokens are written in, so the file draws the same outside the app. `kit` (GH-1146) embeds the component kit. */
export const standaloneHtml = (code: string, title: string, kit?: { css: string; js: string }): string => {
  const { "--scheme": scheme, ...vars } = themeVars();
  const root = Object.entries(vars).map(([k, v]) => `${k}:${v};`).join("");
  const esc = title.replace(/[<&]/g, (c) => (c === "<" ? "&lt;" : "&amp;"));
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc}</title>
<style>:root{${root}color-scheme:${scheme}}body{margin:16px;background:var(--background);color:var(--foreground);font:13px var(--font-sans,system-ui)}</style>${kit ? `<style>${kit.css}</style><script>${kit.js}</script>\n` : ""}</head><body>
${code}
</body></html>
`;
};
/** The download name: the file's own name for a file fence, else `visualization.html`. */
export const fileName = (path: string) => path.split(/[\\/]/).pop() || "visualization.html";

/** A map of at most 100 entries; the oldest goes first. */
const bounded = <V>() => {
  const m = new Map<string, V>();
  return {
    get: (k: string) => m.get(k),
    set: (k: string, v: V) => {
      m.delete(k);
      m.set(k, v);
      if (m.size > 100) m.delete(m.keys().next().value!);
    },
  };
};
/**
 * Last height of a visualization by its HTML, and last text of a visualization file by folder and path. The timeline is virtualized: a block
 * scrolled away is unmounted; remounted it opened at 48px (a file fence at its "drawing" line) and grew once drawn, moving the rows around it.
 * With these it opens at its last size.
 */
export const lastHeight = bounded<number>();
export const lastFile = bounded<string>();
