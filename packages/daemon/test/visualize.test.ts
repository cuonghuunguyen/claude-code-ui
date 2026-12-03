// @module-tag user-visible
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";
import { markdownStylePluginDir, markdownStyleSystem } from "../src/markdown-style.ts";
import { VISUALIZE_KIT_CSS, VISUALIZE_KIT_JS, VISUALIZE_KIT_NAMES } from "@claude-ui/protocol/visualize-kit";
import { VISUALIZE_CSP, VISUALIZE_FIT, VISUALIZE_SHELL, visualizePluginDir, visualizeSystem } from "../src/visualize.ts";

it("the CSP is exactly the documented policy", () => {
  expect(VISUALIZE_CSP).toBe(
    "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com https://unpkg.com; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src data: https://fonts.gstatic.com; img-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
  );
});

it("a side install finds the plugin next to its cli.js", () => {
  const dist = join(mkdtempSync(join(tmpdir(), "viz-")), "node_modules/claude-code-ui/dist");
  mkdirSync(join(dist, "plugins/visualize/skills/visualize"), { recursive: true });
  writeFileSync(join(dist, "cli.js"), "");
  expect(visualizePluginDir(pathToFileURL(join(dist, "cli.js")).href)).toBe(join(dist, "plugins/visualize"));
});

// A fixture skill: the shipped wording is the skill author's to change, the parsing is ours.
const pluginWith = (skill: string | undefined): string => {
  const dir = mkdtempSync(join(tmpdir(), "viz-skill-"));
  if (skill !== undefined) {
    mkdirSync(join(dir, "skills/visualize"), { recursive: true });
    writeFileSync(join(dir, "skills/visualize/SKILL.md"), skill);
  }
  return dir;
};

it("visualizeSystem is the description, a blank line and the body, without frontmatter", () => {
  expect(visualizeSystem(pluginWith("---\nname: visualize\ndescription: WHEN-TEXT\n---\n\nBODY-TEXT\n"))).toBe("WHEN-TEXT\n\nBODY-TEXT");
});

it("visualizeSystem reads a CRLF skill file (a Windows checkout with autocrlf)", () => {
  expect(visualizeSystem(pluginWith("---\r\nname: visualize\r\ndescription: WHEN-TEXT\r\n---\r\nBODY-TEXT\r\n"))).toBe("WHEN-TEXT\n\nBODY-TEXT");
});

it("visualizeSystem is undefined without a description, a frontmatter, a file, a folder or a dir", () => {
  expect(visualizeSystem(pluginWith("---\nname: visualize\n---\nBODY-TEXT\n"))).toBeUndefined();
  expect(visualizeSystem(pluginWith("BODY-TEXT\n"))).toBeUndefined();
  expect(visualizeSystem(pluginWith(undefined))).toBeUndefined();
  expect(visualizeSystem(undefined)).toBeUndefined();
  expect(visualizeSystem(join(tmpdir(), "no-such-plugin"))).toBeUndefined();
});

it("the shipped skill has a description and yields a non-empty system text", () => {
  const dir = visualizePluginDir()!;
  expect(readFileSync(join(dir, "skills/visualize/SKILL.md"), "utf8")).toMatch(/^description:\s*\S/m);
  expect(visualizeSystem(dir)).toEqual(expect.stringMatching(/\S/));
});

it("visualizeSystem for OpenCode puts the HTML in the fence (no uploads folder, no file write); the Claude text is unchanged; a drifted SKILL.md falls back untransformed", { tags: ["regression"] }, () => {
  const dir = visualizePluginDir()!;
  const oc = visualizeSystem(dir, "opencode")!;
  expect(oc).not.toMatch(/Write tool|<session id>|additional working directory|uploads\//);
  expect(oc).toContain("directly in the fence");
  expect(oc).toContain("Example fragment (the fence content):");
  expect(oc).toContain("Draw one whenever the reply covers");
  expect(visualizeSystem(dir, "claude")).toBe(visualizeSystem(dir));
  expect(visualizeSystem(dir)).toContain("uploads");
  const drift = pluginWith("---\nname: visualize\ndescription: D\n---\nBODY with uploads\n");
  expect(visualizeSystem(drift, "opencode")).toBe("D\n\nBODY with uploads");
});

it("the shell script is valid and renders only a render message from the parent", () => {
  const script = /<script>([\s\S]*)<\/script>/.exec(VISUALIZE_SHELL)![1]!;
  const written: string[] = [];
  const handlers: ((e: unknown) => void)[] = [];
  const posted: unknown[] = [];
  const parent = { postMessage: (m: unknown) => posted.push(m) };
  new Function("parent", "addEventListener", "document", script)(parent, (_: string, h: (e: unknown) => void) => handlers.push(h), { open() {}, write: (s: string) => written.push(s), close() {} });
  expect(posted).toEqual([{ v: 1, type: "ready" }]);
  const send = (source: unknown, data: unknown) => handlers[0]!({ source, data });
  send({}, { v: 1, type: "render", html: "<p>no</p>" }); // not the parent
  send(parent, { v: 2, type: "render", html: "<p>no</p>" });
  expect(written).toEqual([]);
  send(parent, { v: 1, type: "render", html: "<p>yes</p>", vars: { "--background": "#fff", "--bad": "red;}</style>", "x y": "1" } });
  expect(written).toHaveLength(1);
  expect(written[0]).toContain("--background:#fff;");
  expect(written[0]).not.toContain("--bad");
  expect(written[0]).not.toContain("x y");
  expect(written[0]!.endsWith("<p>yes</p>")).toBe(true);
  send(parent, { v: 1, type: "render", html: "<p>again</p>" }); // once only
  expect(written).toHaveLength(1);
});

it("the written prefix paints the page with the host colours and color-scheme before the fence HTML", () => {
  const script = /<script>([\s\S]*)<\/script>/.exec(VISUALIZE_SHELL)![1]!;
  const written: string[] = [];
  const handlers: ((e: unknown) => void)[] = [];
  const parent = { postMessage() {} };
  new Function("parent", "addEventListener", "document", script)(parent, (_: string, h: (e: unknown) => void) => handlers.push(h), { open() {}, write: (s: string) => written.push(s), close() {} });
  handlers[0]!({ source: parent, data: { v: 1, type: "render", html: "<p>x</p>", vars: { "--background": "#111", "--scheme": "dark" } } });
  const doc = written[0]!;
  expect(doc).toContain(":root{--background:#111;--scheme:dark;}");
  expect(doc).toContain("html{color-scheme:var(--scheme,light)}");
  expect(doc).toContain("html,body{margin:0;background:var(--background);color:var(--foreground);font:13px var(--font-sans,ui-sans-serif,system-ui,sans-serif)}body{padding:12px}");
  expect(doc.split(VISUALIZE_KIT_CSS)[0]).not.toContain("background:transparent"); // the page itself; the kit has its own transparent tracks
  // Narrow-frame fallbacks at specificity 0, before the fence HTML so its own CSS wins.
  expect(VISUALIZE_FIT).toContain(":where(*,*::before,*::after){box-sizing:border-box;min-width:0}");
  expect(doc.indexOf("<style>")).toBeLessThan(doc.indexOf("<p>x</p>"));
  // The theme listener of the written document sets the same variables, --scheme included, and refuses unsafe ones.
  // Component kit (GH-1146): its CSS follows the narrow-frame fallbacks in the same style tag, its JS is a second script after the theme script, both before the fence HTML.
  expect(doc).toContain(`${VISUALIZE_FIT}${VISUALIZE_KIT_CSS}</style>`);
  const scripts = [...doc.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
  expect(scripts).toHaveLength(2);
  expect(scripts[1]).toBe(VISUALIZE_KIT_JS);
  expect(doc.indexOf(VISUALIZE_KIT_JS)).toBeLessThan(doc.indexOf("<p>x</p>"));
  const inner = scripts[0]!;
  const style: Record<string, string> = {};
  const listeners: ((e: unknown) => void)[] = [];
  const p2 = { postMessage() {} };
  const fired: string[] = [];
  new Function("parent", "addEventListener", "document", "ResizeObserver", "dispatchEvent", inner)(p2, (t: string, h: (e: unknown) => void) => t === "message" && listeners.push(h), { documentElement: { scrollHeight: 0, getBoundingClientRect: () => ({ height: 0 }), style: { setProperty: (k: string, v: string) => (style[k] = v) } } }, class { observe() {} }, (e: Event) => fired.push(`${e.type}:${style["--background"]}`));
  listeners[0]!({ source: p2, data: { v: 1, type: "theme", vars: { "--background": "#fff", "--scheme": "light", "--bad": "a;b" } } });
  expect(style).toEqual({ "--background": "#fff", "--scheme": "light" });
  // JS-drawn visuals redraw on `themechange`, fired after the variables are set.
  expect(fired).toEqual(["themechange:#fff"]);
  // Height is the root box: scrollHeight never falls below the frame height, so the frame could not shrink.
  let sent: unknown;
  const content = { height: 50 };
  const shrink = new Function("parent", "addEventListener", "document", "ResizeObserver", inner);
  shrink({ postMessage: (m: unknown) => (sent = m) }, (t: string, h: () => void) => t === "load" && h(), { documentElement: { scrollHeight: 432, getBoundingClientRect: () => content, style: {} } }, class { observe() {} });
  expect(sent).toEqual({ v: 1, type: "height", height: 50 });
});

it("the plugin's SessionStart hook hands the model the same text as OpenCode's system, except on resume and fork", () => {
  const hook = (source: string) => execFileSync(process.execPath, [join(visualizePluginDir()!, "hooks/session-start.mjs")], { input: JSON.stringify({ source }), encoding: "utf8" });
  for (const source of ["startup", "clear", "compact"])
    expect(JSON.parse(hook(source))).toEqual({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: visualizeSystem(visualizePluginDir()) } });
  for (const source of ["resume", "fork"]) expect(hook(source)).toBe("");
});

it("the markdown-style hook hands the model the rule OpenCode gets as system (answer first, <details> form), except on resume and fork", () => {
  const dir = markdownStylePluginDir()!;
  const hook = (source: string) => execFileSync(process.execPath, [join(dir, "hooks/session-start.mjs")], { input: JSON.stringify({ source }), encoding: "utf8" });
  expect(markdownStyleSystem(dir)).toContain("Rule: answer first, depth folded.");
  expect(markdownStyleSystem(dir)).toContain("<summary>Why this works</summary>");
  for (const source of ["startup", "clear", "compact"])
    expect(JSON.parse(hook(source))).toEqual({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: markdownStyleSystem(dir) } });
  for (const source of ["resume", "fork"]) expect(hook(source)).toBe("");
  expect(markdownStyleSystem(undefined)).toBeUndefined();
});

// The kit is a public contract (GH-1146): old transcripts re-render with the current kit, so names are add-only.
const BATCH_1 = {
  classes: ["v-cards", "v-card", "v-callout", "v-badge", "v-list", "v-table", "v-matrix", "v-stat", "v-progress", "v-steps"],
  elements: ["v-bars", "v-line", "v-donut", "v-diff"],
  attributes: ["unit", "horizontal", "sort", "colors", "label", "file"],
  variants: ["ok", "warn", "bad", "info"],
  states: ["done", "open", "blocked", "run", "fail", "skip", "yes", "no", "part", "n"],
};

it("the kit is the public contract: every batch 1 name is still there, and every v- name of the skill's Components section exists in the kit", { tags: ["contract"] }, () => {
  for (const [group, names] of Object.entries(BATCH_1)) for (const n of names) expect(VISUALIZE_KIT_NAMES[group as keyof typeof BATCH_1], `${group}: ${n}`).toContain(n);
  const skill = readFileSync(join(visualizePluginDir()!, "skills/visualize/SKILL.md"), "utf8");
  const section = /\nComponents:[\s\S]*?\n\n/.exec(skill)?.[0] ?? "";
  expect(section).toContain("v-bars");
  const used = new Set(section.match(/\bv-[a-z]+\b/g));
  for (const n of used) {
    const known = VISUALIZE_KIT_CSS.includes(`.${n}`) || VISUALIZE_KIT_JS.includes(`"${n}"`);
    expect(known, `skill names ${n}, the kit has none`).toBe(true);
  }
  // The shell embeds both strings in its own script and style: a closing tag inside would end them early. No eval: the frame CSP forbids it.
  for (const s of [VISUALIZE_KIT_CSS, VISUALIZE_KIT_JS]) expect(s).not.toMatch(/<\/(script|style)/i);
  expect(VISUALIZE_KIT_JS).not.toMatch(/\beval\(|new Function/);
});

it("every kit CSS rule is at specificity 0 under :where(), so the fence's own CSS wins", { tags: ["contract"] }, () => {
  // Selector of each rule: text before `{` that is not inside a declaration block; @media/@keyframes wrappers and keyframe stops are skipped.
  const bare = [...VISUALIZE_KIT_CSS.matchAll(/(?:^|[}\n])([^{}\n@]+)\{/g)].map((m) => m[1]!.trim()).filter((s) => s !== "from" && s !== "to" && !s.startsWith(":where("));
  expect(bare).toEqual([]);
});

it("the OpenCode system text also carries the Components section", { tags: ["contract"] }, () => {
  const oc = visualizeSystem(visualizePluginDir()!, "opencode")!;
  expect(oc).toContain("Components:");
  expect(oc).toContain("<v-bars");
});

it("status variants come after every component default of --v, or the default wins by source order (callout warn, badge ok, progress bad)", { tags: ["regression"] }, () => {
  const last = (re: RegExp) => Math.max(...[...VISUALIZE_KIT_CSS.matchAll(re)].map((m) => m.index!));
  const defaults = last(/:where\(\.v-(?:callout|badge|progress)\)\{--v:/g);
  const variants = [...VISUALIZE_KIT_CSS.matchAll(/\)\.(ok|warn|bad|info)\)?\{--v:/g)].map((m) => m.index!);
  expect(variants).toHaveLength(4);
  for (const v of variants) expect(v).toBeGreaterThan(defaults);
});
