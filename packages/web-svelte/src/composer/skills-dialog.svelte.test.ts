// @module-tag user-visible
import { flushSync, mount, unmount } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import type { SkillRow, SlashCommand } from "@claude-ui/protocol";
import type { Request } from "@web/client.ts";
import SkillsDialog from "./skills-dialog.svelte";
import { addPrompt, all, click, closed, q, settle, type as typeIn } from "./dialog-test-utils.ts";

const skill = (name: string, over: Partial<SkillRow> = {}): SkillRow => ({ name, displayName: name, description: `${name} desc`, source: "user", tokens: 100, state: "on", advertised: true, handles: {}, ...over });
const SKILLS: SkillRow[] = [
  skill("probe", { source: "project", tokens: 17 }),
  skill("review-pr", { source: "user", tokens: 285 }),
  skill("ponytail:ponytail", { source: "plugin", tokens: 281, lockedBy: "plugin", handles: { aliases: ["ponytail"] } }),
  skill("hidden", { source: "user", tokens: 40, state: "off", advertised: false }),
  skill("fixed", { source: "user", state: "name-only", lockedBy: "reserved-name" }),
];
const cmd = (name: string, description: string, argumentHint = ""): SlashCommand => ({ name, description, argumentHint });
const COMMANDS = [cmd("compact", "Shrink the transcript"), cmd("probe", "Probe skill"), cmd("review-pr", "Review a PR", "<pr>"), cmd("ponytail:ponytail", "Lazy")];

let app: ReturnType<typeof mount> | undefined;
afterEach(() => {
  if (app) unmount(app);
  app = undefined;
  document.body.innerHTML = "";
});

type Handler = (msg: Request) => unknown;
async function render(handlers: Record<string, Handler> = {}, commands = COMMANDS, extra: Record<string, unknown> = {}) {
  let skills = structuredClone(SKILLS);
  const calls: Request[] = [];
  const request = vi.fn(async (msg: Request) => {
    calls.push(msg);
    const h = handlers[msg.type];
    if (h) return h(msg);
    if (msg.type === "skills.list") return { skills };
    if (msg.type === "skills.setState") {
      const m = msg as { name: string; state: string };
      skills = skills.map((s) => (s.name === m.name ? { ...s, state: m.state } : s));
      return { skills, confirmed: true };
    }
    return {};
  });
  addPrompt();
  const runs: unknown[] = [];
  const props = $state({ open: true, changed: 0, onClose: () => void (props.open = false) });
  app = mount(SkillsDialog, { target: document.body, props: { cwd: "/p", sessionId: "s1", commands, request: request as never, onRun: (r: unknown) => runs.push(r), ...extra, get open() { return props.open; }, get changed() { return props.changed; }, onClose: () => props.onClose() } });
  await settle();
  const text = () => q("skills-dialog")?.textContent ?? "";
  const state = (label: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  return { text, state, calls, runs, props, setChanged: async (n: number) => ((props.changed = n), await settle()) };
}

it("lists commands with their skills: meta text, state buttons, locks (no button, reason as tooltip), inert rows last; ordered by source then name", async () => {
  const d = await render();
  expect(d.calls[0]).toEqual({ type: "skills.list", cwd: "/p", sessionId: "s1" });
  expect(d.text()).toContain("Slash commands");
  expect(all("skills-row").map((r) => r.textContent!.replace(/\s+/g, ""))).toEqual([
    "/compactShrinkthetranscript".replace(/\s+/g, ""),
    "/ponytail:ponytailplugin·~281tokensOn·locked",
    "/probeproject·<20tokensOn",
    "/review-pruser·~285tokensOn",
    "/fixeduser·~100tokensNameonly·locked",
    "/hiddenuser·~40tokensOff",
  ]);
  expect(all("skills-inert").map((r) => r.textContent!.replace(/\s+/g, " ").trim())).toEqual(["/fixeduser · ~100 tokens", "/hiddenuser · ~40 tokens"]);
  expect(all("skills-lock").map((l) => [l.textContent!.trim(), l.title])).toEqual([
    ["On · locked", "Controlled by its plugin"],
    ["Name only · locked", "This name can't be saved in settings; rename the skill's folder or file to change it"],
  ]);
  expect(d.state("/ponytail:ponytail: On")).toBeNull();
});

it("state button: tooltip, the next state at once, other rows stay usable while it saves", async () => {
  let release!: (v: unknown) => void;
  let saved = SKILLS;
  const d = await render({ "skills.list": () => ({ skills: saved }), "skills.setState": () => new Promise((r) => (release = r)) });
  const btn = d.state("/probe: On");
  expect(btn.title).toBe("Claude sees it and you can invoke it. Click to change.");
  await click(btn);
  expect(d.calls.at(-1)).toEqual({ type: "skills.setState", cwd: "/p", sessionId: "s1", name: "probe", state: "name-only", handles: {} });
  expect(btn.textContent!.trim()).toBe("Name only");
  expect(all("skills-state").some((b) => (b as HTMLButtonElement).disabled)).toBe(false);
  saved = SKILLS.map((s) => (s.name === "probe" ? { ...s, state: "name-only" } : s));
  release({ skills: saved, confirmed: true });
  await settle();
  expect(d.state("/probe: Name only").title).toBe("Claude sees only its name. Click to change.");
  expect(q("banner-success")).toBeNull();
});

it("fast clicks walk the cycle and only the last state is sent after the running save", async () => {
  const releases: (() => void)[] = [];
  const d = await render({ "skills.setState": (m) => new Promise((r) => releases.push(() => r({ skills: SKILLS.map((s) => (s.name === "probe" ? { ...s, state: (m as { state: SkillRow["state"] }).state } : s)), confirmed: true }))) });
  for (const from of ["On", "Name only", "User only"]) await click(d.state(`/probe: ${from}`));
  expect(d.state("/probe: Off")).toBeTruthy();
  releases[0]!();
  await settle();
  expect(d.calls.filter((c) => c.type === "skills.setState").map((c) => (c as { state: string }).state)).toEqual(["name-only", "off"]);
});

it("cycles name-only → user-invocable-only → off → on", async () => {
  const d = await render();
  for (const [from, to] of [["On", "Name only"], ["Name only", "User only"], ["User only", "Off"], ["Off", "On"]] as const) {
    await click(d.state(`/probe: ${from}`));
    expect(d.state(`/probe: ${to}`)).toBeTruthy();
  }
  expect(d.calls.filter((c) => c.type === "skills.setState").map((c) => (c as { state: string }).state)).toEqual(["name-only", "user-invocable-only", "off", "on"]);
});

it("a hidden skill can be turned back on from its inert row", async () => {
  const d = await render();
  await click(d.state("/hidden: Off"));
  expect(d.calls.filter((c) => c.type === "skills.setState").at(-1)).toMatchObject({ name: "hidden", state: "on" });
});

const note = () => q("switch-note")?.textContent?.trim();

it("an unconfirmed save shows the 'Saved, but…' note under the row with the daemon's state", async () => {
  const d = await render({ "skills.setState": () => ({ skills: SKILLS, confirmed: false }) });
  await click(d.state("/probe: On"));
  expect(note()).toBe("Saved. This session still has the old state and may not have reloaded yet; reopen the dialog to check.");
  expect(q("banner-success")).toBeNull();
  expect(d.state("/probe: On")).toBeTruthy();
});

it("a CLI timeout shows the 'took too long' note and re-reads the list", async () => {
  const slow = await render({ "skills.setState": () => Promise.reject(Object.assign(new Error("Claude CLI timed out after 30s"), { code: "cli_timeout" })) });
  await click(slow.state("/probe: On"));
  expect(note()).toBe("No confirmation from Claude Code in time; this session still has the old state. Retry, or reopen the dialog to check.");
  expect(slow.calls.filter((c) => c.type === "skills.list")).toHaveLength(2);
});

it("another failure puts the state back with the reason under the row", async () => {
  const d = await render({ "skills.setState": () => Promise.reject(new Error("This setting cannot be changed")) });
  await click(d.state("/probe: On"));
  expect(note()).toBe("probe was not changed: This setting cannot be changed");
  expect(d.state("/probe: On")).toBeTruthy();
});

const firstSpans = () => all("skills-row").map((r) => r.querySelector("span")!.textContent!.trim());

it("filters by name, description and source; texts for no match", async () => {
  const d = await render();
  await typeIn(q("skills-filter")!, "/PRO");
  expect(firstSpans()).toEqual(["/probe"]);
  await typeIn(q("skills-filter")!, "plugin");
  expect(firstSpans()).toEqual(["/ponytail:ponytail"]);
  await typeIn(q("skills-filter")!, "zzz");
  expect(d.text()).toContain("No matching commands.");
});

it("shows the empty text when there is nothing at all", async () => {
  const empty = await render({ "skills.list": () => ({ skills: [] }) }, []);
  expect(empty.text()).toContain("No slash commands available.");
});

it("clicking a command runs it as the picker does and closes the dialog; inert rows do not run", async () => {
  const d = await render();
  const rows = all("skills-row");
  await click(rows.find((r) => r.textContent!.trim().startsWith("/review-pr"))!.querySelector("button"));
  expect(d.runs).toEqual([{ text: "/review-pr " }]);
  await closed();
  expect(q("skills-dialog")).toBeNull();
  d.props.open = true;
  await settle();
  expect(all("skills-inert")[0]!.tagName).toBe("DIV");
  await click(all("skills-row")[0]!.querySelector("button"));
  expect(d.runs.at(-1)).toEqual({ send: "/compact" });
});

it("shows commands alone when the CLI has no skill list", async () => {
  await render({ "skills.list": () => ({ skills: [] }) });
  expect(firstSpans()).toEqual(["/compact", "/ponytail:ponytail", "/probe", "/review-pr"]);
});

it("shows the load error together with the commands", async () => {
  const bad = await render({ "skills.list": () => Promise.reject(new Error("boom")) });
  expect(bad.text()).toContain("Failed to load skills: boom");
  expect(all("skills-row")).toHaveLength(COMMANDS.length);
});

it("rows and state buttons are 44 px high on phone and buttons for the keyboard; Esc closes", async () => {
  await render();
  expect(all("skills-row")[1]!.querySelector("button")!.className).toContain("min-h-11");
  expect(all("skills-state")[0]!.className).toContain("max-md:h-11");
  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await closed();
  expect(q("skills-dialog")).toBeNull();
});

it("with OpenCode flags the state button cycles On, Ask, Off and no token count shows", async () => {
  const config = { mcpScopes: ["project"], mcpTransports: ["stdio", "http"], skillStates: ["on", "ask", "off"], gaps: { skillTokens: "OpenCode does not report a token count." } } as const;
  const rows = [skill("probe", { source: "project", tokens: undefined }), skill("denied", { source: "user", tokens: undefined, state: "off" })];
  const saved = (m: Request) => ({ skills: rows.map((r) => (r.name === (m as { name: string }).name ? { ...r, state: (m as { state: SkillRow["state"] }).state } : r)), confirmed: (m as { name: string }).name !== "probe" });
  const d = await render({ "skills.list": () => ({ skills: rows }), "skills.setState": saved }, [cmd("probe", "Probe skill")], { engine: "opencode", config: config as never });
  expect(d.calls[0]).toEqual({ type: "skills.list", cwd: "/p", sessionId: "s1", engine: "opencode" });
  expect(all("skills-row").map((r) => r.textContent!.replace(/\s+/g, ""))).toEqual(["/probeprojectOn", "/denieduserOff"]);
  expect(q("skills-tokens-gap")!.textContent).toBe("OpenCode does not report a token count.");
  expect(d.text()).not.toContain("tokens ·");
  expect(d.state("/probe: On").title).toBe("The agent loads it without asking. Click to change.");
  await click(d.state("/probe: On"));
  expect(d.calls.filter((c) => c.type === "skills.setState").at(-1)).toEqual({ type: "skills.setState", cwd: "/p", sessionId: "s1", engine: "opencode", name: "probe", state: "ask", handles: {} });
  // A folder with a busy session was not reloaded: the notice says when it applies, not Claude's "old state" text.
  expect(d.text()).toContain("Saved in opencode.json. OpenCode uses it when the sessions of this folder are idle.");
  // The folder was reloaded when its sessions were idle (config.changed): the note goes and the rows are read again.
  const reads = d.calls.filter((c) => c.type === "skills.list").length;
  await d.setChanged(1);
  expect(d.text()).not.toContain("Saved in opencode.json");
  expect(d.calls.filter((c) => c.type === "skills.list")).toHaveLength(reads + 1);
  // Off is followed by On again.
  await click(d.state("/denied: Off"));
  expect(d.calls.filter((c) => c.type === "skills.setState").at(-1)).toMatchObject({ name: "denied", state: "on" });
});

it("two skills with one name (Codex) switch alone; the list names the files it could not read; no word of OpenCode", async () => {
  const config = { mcpScopes: ["user"], mcpTransports: [], skillStates: ["on", "off"], texts: { skillPrefix: "$" }, gaps: {} } as const;
  let rows = [skill("mine", { displayName: "mine (project)", handles: { path: "/p/mine/SKILL.md" } }), skill("mine", { displayName: "mine (user)", handles: { path: "/u/mine/SKILL.md" } })];
  let confirmed = true;
  let release = () => {};
  const d = await render(
    {
      "skills.list": () => ({ skills: rows, errors: [{ path: "/p/bad/SKILL.md", message: "missing field `description`" }] }),
      "skills.setState": async (m) => {
        await new Promise<void>((r) => (release = r));
        const { state, handles } = m as unknown as SkillRow;
        rows = rows.map((r) => (r.handles!.path === handles!.path ? { ...r, state } : r));
        return { skills: rows, confirmed };
      },
    },
    [cmd("compact", "Compact")],
    { engine: "codex", config: config as never },
  );
  const states = () => all("skills-state").map((b) => b.getAttribute("aria-label"));
  expect(states()).toEqual(["$mine (project): On", "$mine (user): On"]);
  expect(q("skills-errors")!.textContent).toBe("/p/bad/SKILL.md: missing field `description`");
  await click(d.state("$mine (user): On"));
  // Also while it is saved.
  expect(states()).toEqual(["$mine (project): On", "$mine (user): Off"]);
  expect(d.calls.at(-1)).toMatchObject({ type: "skills.setState", state: "off", handles: { path: "/u/mine/SKILL.md" } });
  release();
  await settle();
  expect(states()).toEqual(["$mine (project): On", "$mine (user): Off"]);
  confirmed = false;
  await click(d.state("$mine (project): On"));
  release();
  await settle();
  expect(d.text()).toContain("old state");
  expect(d.text()).not.toMatch(/opencode/i);
});

it("an unconfirmed note goes when the list shows the new state", async () => {
  let saved = SKILLS;
  const d = await render({ "skills.list": () => ({ skills: saved }), "skills.setState": () => { saved = SKILLS.map((s) => (s.name === "probe" ? { ...s, state: "name-only" } : s)); return { skills: SKILLS, confirmed: false }; } });
  await click(d.state("/probe: On"));
  expect(d.state("/probe: Name only")).toBeTruthy();
  expect(note()).toBeUndefined();
});

// The app builds one props object for the lazy dialog: a `config.changed` replaces every prop at once, with the same values.
it("a config change keeps the open dialog: no reload from scratch, the note and the focus stay", async () => {
  let bag = $state.raw({ changed: 0 });
  const request = vi.fn(async (msg: Request) => {
    if (msg.type === "skills.list") return { skills: structuredClone(SKILLS) };
    if (msg.type === "skills.setState") throw new Error("boom");
    return {};
  });
  app = mount(SkillsDialog, {
    target: document.body,
    props: { commands: COMMANDS, onRun: vi.fn(), request: request as never, onClose: vi.fn(), get open() { return !!bag; }, get cwd() { return bag && "/p"; }, get sessionId() { return bag && "s1"; }, get changed() { return bag.changed; } },
  });
  await settle();
  all("skills-state")[0]!.focus();
  await click(all("skills-state")[0]);
  expect(q("switch-note")!.textContent).toContain("boom");
  const focused = document.activeElement;
  bag = { changed: 1 };
  flushSync();
  expect(all("skills-row").length).toBeGreaterThan(0);
  await settle();
  expect(q("switch-note")!.textContent).toContain("boom");
  expect(document.activeElement).toBe(focused);
});

// A broken settings file is listed as no overrides ("on"): that is not the save having arrived.
it("a save the daemon refused keeps its note when the list shows the wanted state", { tags: ["regression"] }, async () => {
  let listed: SkillRow["state"] = "off";
  const d = await render({
    "skills.list": () => ({ skills: [skill("probe", { state: listed })] }),
    "skills.setState": () => {
      listed = "on";
      throw Object.assign(new Error("cannot read settings.local.json"), { code: "cli_failed" });
    },
  });
  await click(d.state("/probe: Off"));
  expect(note()).toBe("probe was not changed: cannot read settings.local.json");
});
