// @module-tag user-visible
import { describe, expect, it } from "vitest";
import { agentOf, denialsOf, modeBlock, modeOf, primaryAgents, subagents, type OpenCodeAgent, type Rule } from "../src/opencode-engine.ts";

const r = (permission: string, pattern: string, action: Rule["action"]): Rule => ({ permission, pattern, action });
const flat = (rules: Rule[]) => rules.map((x) => `${x.permission}:${x.pattern}:${x.action}`);

const plan: OpenCodeAgent = { name: "plan", mode: "primary", permission: [r("*", "*", "allow"), r("edit", "*", "deny"), r("edit", ".opencode/plans/*.md", "allow")] };
const build: OpenCodeAgent = { name: "build", mode: "primary", permission: [r("*", "*", "allow")] };
const review: OpenCodeAgent = { name: "review", mode: "primary", permission: [r("*", "*", "allow"), r("edit", "*", "deny"), r("bash", "*", "ask")] };

describe("OpenCode agents", () => {
  it("primaryAgents keeps build, plan and a custom primary agent; drops hidden and subagents", () => {
    const list: OpenCodeAgent[] = [
      build,
      { name: "compaction", mode: "primary", hidden: true, permission: [] },
      { name: "explore", mode: "subagent", permission: [] },
      { name: "general", mode: "subagent", permission: [] },
      plan,
      review,
      { name: "secret", mode: "primary", hidden: true, permission: [] },
      { name: "summary", mode: "primary", hidden: true, permission: [] },
      { name: "title", mode: "primary", hidden: true, permission: [] },
      { name: "helper", mode: "subagent", hidden: null, permission: [] },
      { name: "any", mode: "all", hidden: null, permission: [] },
    ];
    expect(primaryAgents(list).map((a) => a.name)).toEqual(["build", "plan", "review", "any"]);
    // The `@` picker: subagents and mode `all`; never hidden or primary-only.
    expect(subagents(list).map((a) => a.name)).toEqual(["explore", "general", "helper", "any"]);
  });

  it("denialsOf returns plan's edit rules in order and nothing for build", () => {
    expect(denialsOf(plan.permission)).toEqual([r("edit", "*", "deny"), r("edit", ".opencode/plans/*.md", "allow")]);
    expect(denialsOf(build.permission)).toEqual([]);
    expect(denialsOf(review.permission)).toEqual([r("edit", "*", "deny")]);
  });

  it("GH-684: an agent's own allow rules never reach the block (Ask before edits keeps asking); its denials, and the exceptions that follow a denial, do", () => {
    const perm = [r("*", "*", "allow"), r("bash", "*", "allow"), r("bash", "rm *", "deny"), r("edit", "*", "ask")];
    expect(denialsOf(perm)).toEqual([r("bash", "rm *", "deny")]);
    // Ask before edits: bash asks for everything, the agent's rm deny still wins; nothing of the agent's allow-all is appended.
    const block = modeBlock("default", [], denialsOf(perm), { agent: "ops" });
    expect(flat(block.filter((x) => x.permission === "bash"))).toEqual(["bash:*:ask", "bash:rm *:deny"]);
    expect(block.some((x) => x.action === "allow" && x.permission === "bash")).toBe(false);
    // A carve-out after a denial stays with it (plan may write its plan files).
    expect(denialsOf([r("edit", "*", "ask"), r("edit", "*", "deny"), r("edit", "plans/*.md", "allow"), r("webfetch", "*", "allow")])).toEqual([r("edit", "*", "deny"), r("edit", "plans/*.md", "allow")]);
  });

  it("GH-1057: a deny on permission * keeps the agent's later exceptions for other permissions, in the agent's order", { tags: ["regression"] }, () => {
    const perm = [r("*", "*", "deny"), r("bash", "git *", "ask"), r("read", "*", "allow")];
    expect(denialsOf(perm)).toEqual(perm);
    // The tail after the always rules repeats them in order: git asks and read is allowed, not denied.
    const block = modeBlock("default", [r("bash", "git status *", "allow")], denialsOf(perm), { agent: "locked" });
    expect(flat(block.slice(block.findIndex((x) => x.pattern === "denials")))).toEqual(expect.arrayContaining(["*:*:deny", "bash:git *:ask", "read:*:allow"]));
    // A rule before the deny, or outside its wildcard, stays out.
    expect(denialsOf([r("read", "*", "allow"), r("bash", "*", "deny"), r("edit", "*", "ask")])).toEqual([r("bash", "*", "deny")]);
  });

  it("GH-713: Always allow holds under an agent's ask rule after its deny; a later deny still wins", { tags: ["regression"] }, () => {
    const perm = [r("bash", "*", "deny"), r("bash", "git *", "ask"), r("bash", "git push --force*", "deny"), r("bash", "rm *", "deny")];
    const always = [r("bash", "git status *", "allow"), r("bash", "git push *", "allow"), r("bash", "rm -rf *", "allow")];
    const block = flat(modeBlock("default", always, denialsOf(perm), { agent: "ops" }));
    const tail = block.slice(block.lastIndexOf("claude-ui:denials:allow") + 1);
    // ask answers git status and git push: they come again, each followed by the denials after the ask (a force push stays denied). rm is denied outright.
    expect(tail).toEqual([
      "bash:*:deny", "bash:git *:ask", "bash:git push --force*:deny", "bash:rm *:deny",
      "bash:git status *:allow", "bash:git push --force*:deny", "bash:rm *:deny",
      "bash:git push *:allow", "bash:git push --force*:deny", "bash:rm *:deny",
    ]);
  });

  it("GH-713: several always rules under different asks all hold, in either click order", { tags: ["regression"] }, () => {
    const perm = [r("bash", "*", "deny"), r("bash", "git *", "ask"), r("bash", "npm *", "ask")];
    const act = (block: string[], cmd: string) => {
      const rules = block.map((x) => x.split(":")).filter((x) => x[0] === "bash");
      const hit = rules.filter((x) => new RegExp(`^${x[1]!.replace(/\*/g, ".*")}$`).test(cmd)).pop();
      return hit?.[2];
    };
    for (const always of [[r("bash", "npm test *", "allow"), r("bash", "git status *", "allow")], [r("bash", "git status *", "allow"), r("bash", "npm test *", "allow")]]) {
      const block = flat(modeBlock("default", always, denialsOf(perm), { agent: "ops" }));
      expect(["npm test x", "git status x", "git log x"].map((c) => act(block, c))).toEqual(["allow", "allow", "ask"]);
    }
  });

  it("modeBlock puts the agent marker after the mode marker and the agent's denials after the mode rules", () => {
    expect(flat(modeBlock("acceptEdits", [], denialsOf(review.permission), { agent: "review" }))).toEqual([
      "claude-ui:mode:acceptEdits:allow",
      "claude-ui:agent:review:allow",
      "bash:*:ask",
      "edit:*:allow",
      "webfetch:*:ask",
      "websearch:*:ask",
      "edit:*:deny",
      "claude-ui-*:*:deny",
      "assistant-*:*:deny",
      "orchestration-*:*:deny",
      "claude-ui:always:allow",
    ]);
  });

  it("dontAsk denies what would ask: the tools, the agent's own asks, worker_start and the claude-ui tools; the always-allow rules come after the denies and win", () => {
    const always = [r("bash", "ls *", "allow")];
    const block = modeBlock("dontAsk", always, denialsOf(review.permission), {
      agent: "review",
      agentAsks: [r("read", "*.env", "ask")],
      mcp: "orchestration-abc",
      daemon: [r("claude-ui-abc_terminal_run", "*", "deny")],
    });
    expect(flat(block)).toEqual([
      "claude-ui:mode:dontAsk:allow",
      "claude-ui:agent:review:allow",
      "bash:*:deny",
      "edit:*:deny",
      "webfetch:*:deny",
      "websearch:*:deny",
      "external_directory:*:deny",
      "doom_loop:*:deny",
      "read:*.env:deny",
      "edit:*:deny",
      "claude-ui-*:*:deny",
      "claude-ui-abc_terminal_run:*:deny",
      "assistant-*:*:deny",
      "orchestration-*:*:deny",
      "orchestration-abc_*:*:allow",
      "orchestration-abc_worker_start:*:deny",
      "claude-ui:always:allow",
      "bash:ls *:allow",
      "claude-ui:denials:allow",
      "edit:*:deny",
    ]);
    // Nothing of the block asks: a request in this mode is refused by the engine's safety net, never shown.
    expect(block.some((x) => x.action === "ask")).toBe(false);
    expect(modeOf(block)).toBe("dontAsk");
  });

  it("bypass keeps the plan agent's edit denial last for edit", () => {
    const rules = modeBlock("bypassPermissions", [], denialsOf(plan.permission), { agent: "plan" });
    const edits = rules.filter((x) => x.permission === "edit");
    expect(edits.map((x) => `${x.pattern}:${x.action}`)).toEqual(["*:allow", "*:deny", ".opencode/plans/*.md:allow"]);
  });

  it("agentOf reads the last agent marker; a block without one gives undefined", () => {
    const first = modeBlock("default", [], [], { agent: "build" });
    const second = modeBlock("default", [], [], { agent: "plan" });
    expect(agentOf([...first, ...second])).toBe("plan");
    expect(agentOf(first)).toBe("build");
    expect(agentOf(modeBlock("default", [], []))).toBeUndefined();
    expect(agentOf([])).toBeUndefined();
  });
});
