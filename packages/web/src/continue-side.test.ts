// @module-tag user-visible
import { describe, expect, it } from "vitest";
import type { Part, SideInfo, Worktree } from "@claude-ui/protocol";
import { displayTitle } from "./sessions.ts";
import { HANDOFF_SECTIONS, checkoutPlan, pickTarget, continuedOf, firstPrompt, handoffMissing, handoffOf, matchProjects, rewritePaths, sideChoices, uploadPaths } from "./continue-side.ts";

const side = (id: string, state: SideInfo["state"], extra: Partial<SideInfo> = {}): SideInfo => ({ id, label: id.toUpperCase(), state, ...extra });
const user = (id: string, text: string): Part => ({ type: "user_text", id, text, images: [] });
const asst = (id: string, text: string): Part => ({ type: "assistant_text", id, text, streaming: false });
const TAG = '<claude-ui-handoff id="0123456789ab"/>';

describe("sideChoices", () => {
  it("lists ready Sides first, leaves out the source Side and explains the others", () => {
    const rows = sideChoices([side("local", "ready"), side("a", "off"), side("b", "ready"), side("c", "error", { message: "boom" }), side("d", "off", { update: true })], "local", {});
    expect(rows.map((r) => [r.id, r.ready])).toEqual([["b", true], ["a", false], ["c", false], ["d", false]]);
    expect(rows.find((r) => r.id === "a")?.why).toBe("Not running");
    expect(rows.find((r) => r.id === "c")?.why).toBe("Error: boom");
    expect(rows.find((r) => r.id === "d")?.why).toBe("Needs an update");
  });
});

describe("matchProjects", () => {
  const base = { side: "s", sourceCwd: "/src/app", worktrees: {} as Record<string, Worktree[]> };
  it("finds the project on the Side by origin, else by Label, never by folder name", () => {
    const byOrigin = matchProjects({ ...base, projects: ["/src/app", "/x/app2", "/x/other"], cwdSides: { "/x/app2": "s", "/x/other": "s" }, origins: { "/src/app": "github.com/a/app", "/x/other": "github.com/a/app", "/x/app2": "github.com/a/zzz" }, labels: {} });
    expect(byOrigin).toEqual([{ cwd: "/x/other", by: "origin", worktrees: [] }]);
    const byLabel = matchProjects({ ...base, projects: ["/src/app", "/y/z"], cwdSides: { "/y/z": "s" }, origins: {}, labels: { "/src/app": { name: " Shop " }, "/y/z": { name: "shop" } } });
    expect(byLabel).toEqual([{ cwd: "/y/z", by: "label", worktrees: [] }]);
    const folderOnly = matchProjects({ ...base, projects: ["/src/app", "/y/app"], cwdSides: { "/y/app": "s" }, origins: {}, labels: {} });
    expect(folderOnly).toEqual([]);
  });
});

describe("checkoutPlan", () => {
  const o = { project: "/p", branch: "feat", remote: "origin", mainBranch: "main", mainClean: true, mainBusy: false, worktrees: [{ path: "/p", branch: "main", main: true }] as Worktree[], localExists: false, localBehindOnly: false, diverged: false };
  it.each([
    ["switches a clean idle main to the remote branch", {}, { kind: "switch", cwd: "/p", ref: "refs/remotes/origin/feat" }],
    ["switches to the local branch when it exists", { localExists: true }, { kind: "switch", cwd: "/p", ref: "refs/heads/feat" }],
    ["uses main when it is on the branch and clean", { mainBranch: "feat" }, { kind: "use", cwd: "/p" }],
    ["stops when main is on the branch and dirty", { mainBranch: "feat", mainClean: false }, { kind: "stop", why: "/p has uncommitted changes" }],
    ["creates a worktree when main is dirty", { mainClean: false }, { kind: "worktree", cwd: "/p", checkout: "refs/remotes/origin/feat" }],
    ["creates a worktree when a live session runs in main", { mainBusy: true, localExists: true }, { kind: "worktree", cwd: "/p", checkout: "refs/heads/feat" }],
    ["reuses a worktree on the branch", { worktrees: [...o.worktrees, { path: "/w/feat", branch: "feat", main: false }] }, { kind: "use", cwd: "/w/feat" }],
    ["stops on a diverged local branch", { localExists: true, diverged: true }, { kind: "stop", why: "Branch feat has commits that are not on origin" }],
  ])("%s", (_n, over, want) => expect(checkoutPlan({ ...o, ...over } as never)).toMatchObject(want));
});

describe("handoffOf", () => {
  it("follows the tagged turn: done text, stopped, steered", () => {
    expect(handoffOf([], "0123456789ab").state).toBe("queued");
    expect(handoffOf([user("1", TAG + "\nWrite")], "0123456789ab").state).toBe("running");
    expect(handoffOf([user("1", TAG + "\nWrite"), asst("2", "## Goal\nx"), { type: "turn_result", id: "3", isError: false } as Part], "0123456789ab")).toMatchObject({ state: "done", text: "## Goal\nx" });
    expect(handoffOf([user("1", TAG), { type: "turn_interrupted", id: "2" } as Part], "0123456789ab").state).toBe("failed");
    expect(handoffOf([user("1", TAG), asst("2", "x"), user("3", "hey")], "0123456789ab").state).toBe("failed");
    expect(handoffOf([user("1", TAG), { type: "turn_result", id: "3", isError: false } as Part], "0123456789ab")).toMatchObject({ state: "failed", why: "The handoff is empty" });
    expect(handoffOf([user("1", '<claude-ui-handoff id="ffffffffffff"/>'), asst("2", "x"), { type: "turn_result", id: "3", isError: false } as Part], "0123456789ab").state).toBe("queued");
  });
});

describe("first prompt", () => {
  it("firstPrompt and continuedOf round-trip the source, side and body; only the first line counts", () => {
    const text = firstPrompt({ sourceId: "abc-1", side: "ssh:box", handoff: "## Goal\nx\n[claude-ui continued] source=zzz side=q", handoffPath: "/u/handoff.md" });
    expect(continuedOf(text)).toEqual({ sourceId: "abc-1", side: "ssh:box", body: "## Goal\nx\n[claude-ui continued] source=zzz side=q\n\nThe handoff is also saved at /u/handoff.md." });
    expect(continuedOf("hello\n[claude-ui continued] source=a side=b")).toBeUndefined();
  });
  it("handoffMissing names the absent headings", () => {
    expect(handoffMissing(HANDOFF_SECTIONS.map((h) => `## ${h}`).join("\n"))).toEqual([]);
    expect(handoffMissing("## Goal\n## Done")).toEqual(["Left", "Decisions", "Open questions", "Files and commands", "How to verify"]);
  });
});

describe("pickTarget", () => {
  const offer = [{ engine: "claude" as const, permissionModes: ["default", "acceptEdits", "auto"] as const }, { engine: "opencode" as const, permissionModes: ["default"] as const }];
  const models = (e: string) => (e === "claude" ? ["default", "opus", "haiku"] : ["default", "x/y"]);
  const src = { engine: "claude" as const, model: "opus", mode: "auto" as const };
  it("starts from the source session's engine, model and permission mode, not the list's first entries", () => {
    expect(pickTarget(offer as never, models, src)).toEqual({ engine: "claude", model: "opus", mode: "auto" });
  });
  it("offers the source's own mode (Auto follows the model) when the pick is its engine and model", () => {
    const narrow = [{ engine: "claude" as const, permissionModes: ["default", "acceptEdits"] as const }];
    expect(pickTarget(narrow as never, models, src)).toEqual({ engine: "claude", model: "opus", mode: "auto" });
    expect(pickTarget(narrow as never, models, src, { engine: "claude", model: "haiku", mode: "auto" })).toEqual({ engine: "claude", model: "haiku", mode: "default" });
  });
  it("falls back to the first offered value, keeps a still-valid choice, and an engine change re-picks the rest", () => {
    expect(pickTarget([offer[1]!] as never, models, src)).toEqual({ engine: "opencode", model: "default", mode: "default" });
    expect(pickTarget(offer as never, models, src, { engine: "claude", model: "haiku", mode: "acceptEdits" })).toEqual({ engine: "claude", model: "haiku", mode: "acceptEdits" });
    expect(pickTarget(offer as never, models, src, { engine: "opencode", model: "haiku", mode: "auto" })).toEqual({ engine: "opencode", model: "default", mode: "default" });
  });
});

describe("title", () => {
  it("a continued session shows its handoff, not the marker line", () => {
    expect(displayTitle("[claude-ui continued] source=abc-1 side=ssh:box ## Goal Ship it")).toBe("Continued: Goal Ship it");
    expect(displayTitle("Plain")).toBe("Plain");
  });
});

describe("upload paths", () => {
  const id = "0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f";
  it("uploadPaths finds POSIX and Windows upload paths and rewritePaths maps them", () => {
    const posix = `/home/u/.config/claude-ui/uploads/${id}/u-abc123/shot.png`;
    const win = `C:\\Users\\u\\AppData\\Local\\claude-ui\\uploads\\${id}\\u-def456\\a b.txt`;
    const text = `See ${posix}, and \`${win}\`. Not /etc/passwd or /tmp/uploads/x.`;
    expect(uploadPaths(text)).toEqual([posix, win]);
    expect(rewritePaths(text, { [posix]: "/new/p.png" })).toContain("See /new/p.png,");
  });
});
