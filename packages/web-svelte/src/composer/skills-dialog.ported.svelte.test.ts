// @module-tag user-visible
// Ported from packages/web/src/skills-dialog.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { act, createRoot, h as hx, settle } from "@/lib/test-root.svelte.ts";
import { type ComponentProps } from "svelte";
import { afterEach, expect, it, vi } from "vitest";
import type { SkillRow, SlashCommand } from "@claude-ui/protocol";
import type { Request } from "@web/client.ts";
import SkillsDialog from "./skills-dialog.svelte";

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

let root: ReturnType<typeof createRoot> | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
});

type Handler = (msg: Request) => unknown;
async function render(handlers: Record<string, Handler> = {}, commands = COMMANDS, props: Partial<ComponentProps<typeof SkillsDialog>> = {}) {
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
  const el = document.createElement("div");
  document.body.append(el);
  const prompt = document.createElement("textarea");
  prompt.setAttribute("aria-label", "Prompt");
  Object.defineProperty(prompt, "offsetParent", { get: () => document.body });
  document.body.append(prompt);
  const runs: unknown[] = [];
  let setOpen!: (o: boolean) => void;
  let setChanged!: (n: number) => void;
  function Host() {
    let open = $state(true); const set = (next: any | ((prev: any) => any)) => (open = typeof next === "function" ? (next as (prev: any) => any)(open) : next);
    let changed = $state(0); const setN = (next: any | ((prev: any) => any)) => (changed = typeof next === "function" ? (next as (prev: any) => any)(changed) : next);
    setOpen = set;
    setChanged = setN;
    return hx(SkillsDialog, { get open() { return open; }, cwd: "/p", sessionId: "s1", commands: commands, request: request as never, onRun: (r) => runs.push(r), get onClose() { return () => set(false); }, get changed() { return changed; }, ...props });
  }
  root = createRoot(el);
  root!.render(Host({})); await settle();
  const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const all = (id: string) => [...document.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)];
  const text = () => q("skills-dialog")?.textContent ?? "";
  const click = (e: HTMLElement | null | undefined) => act(async () => void e!.click());
  const type = async (e: HTMLElement, v: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(e, v);
      e.dispatchEvent(new Event("input", { bubbles: true }));
    });
  const state = (label: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  return { q, all, text, click, type, state, calls, runs, setOpen, setChanged: (n: number) => act(async () => setChanged(n)) };
}

// The first dialog render loads Base UI cold.

it("an unconfirmed save shows the 'Saved, but…' notice with the daemon's rows; a CLI timeout the 'took too long' one", async () => {
  const d = await render({ "skills.setState": () => ({ skills: SKILLS, confirmed: false }) });
  await d.click(d.state("/probe: On"));
  expect(d.q("banner-warning")!.textContent).toBe("Saved. This session still has the old state and may not have reloaded yet; reopen the dialog to check.");
  expect(d.q("banner-success")).toBeNull();
  expect(d.state("/probe: On")).toBeTruthy();
  root!.unmount(); await settle();
  const slow = await render({ "skills.setState": () => Promise.reject(Object.assign(new Error("Claude CLI timed out after 30s"), { code: "cli_timeout" })) });
  await slow.click(slow.state("/probe: On"));
  expect(slow.q("banner-warning")!.textContent).toBe("No confirmation from Claude Code in time; this session still has the old state. Retry, or reopen the dialog to check.");
  expect(slow.calls.filter((c) => c.type === "skills.list")).toHaveLength(2);
});

it("filters by name, description and source; texts for no match and for nothing at all", async () => {
  const d = await render();
  await d.type(d.q("skills-filter")!, "/PRO");
  expect(d.all("skills-row").map((r) => r.querySelector("span")!.textContent)).toEqual(["/probe"]);
  await d.type(d.q("skills-filter")!, "plugin");
  expect(d.all("skills-row").map((r) => r.querySelector("span")!.textContent)).toEqual(["/ponytail:ponytail"]);
  await d.type(d.q("skills-filter")!, "zzz");
  expect(d.text()).toContain("No matching commands.");
  root!.unmount(); await settle();
  const empty = await render({ "skills.list": () => ({ skills: [] }) }, []);
  expect(empty.text()).toContain("No slash commands available.");
});

it("shows commands alone when the CLI has no skill list, and the load error with them", async () => {
  const d = await render({ "skills.list": () => ({ skills: [] }) });
  expect(d.all("skills-row").map((r) => r.querySelector("span")!.textContent)).toEqual(["/compact", "/ponytail:ponytail", "/probe", "/review-pr"]);
  root!.unmount(); await settle();
  const bad = await render({ "skills.list": () => Promise.reject(new Error("boom")) });
  expect(bad.text()).toContain("Failed to load skills: boom");
  expect(bad.all("skills-row")).toHaveLength(COMMANDS.length);
});

