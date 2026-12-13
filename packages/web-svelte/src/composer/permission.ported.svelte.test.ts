// @module-tag user-visible
// @module-tag smoke
// Ported from packages/web/src/permission.test.tsx by scripts/codemods/react-test-to-svelte.ts.
import { WithContext, act, constant, createRoot, h, renderToStaticMarkup } from "@/lib/test-root.svelte.ts";
import { describe, expect, it } from "vitest";
import type { Event, Part, PermissionUpdate } from "@claude-ui/protocol";
import PermissionPanel from "./permission.svelte";
import { editedInput, ruleLabel } from "@web/permission-logic.ts";
import { type PermissionAnswer } from "./permission.types.ts";
import { type ViewerTarget } from "@web/viewer.ts";
import { PlanTabContext, SessionEngineContext, ViewerContext } from "@/lib/context.ts";
import { applyEvent, emptySession, pendingPermission, type PermissionRequest } from "@web/store.ts";

const bash: PermissionUpdate = { type: "addRules", rules: [{ toolName: "Bash", ruleContent: "npm test:*" }], behavior: "allow", destination: "localSettings" };
const request = (over: Partial<PermissionRequest> = {}): PermissionRequest => ({
  type: "permission_request",
  id: "r1",
  requestId: "r1",
  toolUseId: "t1",
  tool: "Bash",
  input: { command: "npm test" },
  suggestions: [bash],
  settled: false,
  ...over,
});

describe("ruleLabel", () => {
  it("formats rules the way Claude Code writes them", () => {
    expect(ruleLabel(bash)).toBe("Bash(npm test:*)");
    expect(ruleLabel({ ...(bash as Extract<PermissionUpdate, { type: "addRules" }>), rules: [{ toolName: "WebSearch" }, { toolName: "Read", ruleContent: "//tmp/**" }] })).toBe("WebSearch, Read(//tmp/**)");
    expect(ruleLabel({ type: "addDirectories", directories: ["/tmp"], destination: "session" })).toBe("/tmp");
    expect(ruleLabel({ type: "setMode", mode: "acceptEdits", destination: "session" })).toBe("all edits this session");
  });
});

describe("PermissionPanel", () => {
  
  

  it("a plan request with an empty input shows the plan the daemon attached (display data) with its popup button", () => {
    const part = request({ tool: "ExitPlanMode", input: {}, plan: "## From the plan file", suggestions: [] });
    const html = renderToStaticMarkup(
      h(WithContext, { setup: () => ViewerContext.set(() => {}), child: h(PermissionPanel, { part: part, onRespond: () => {} }) }),
    );
    expect(html).toContain("Claude has written up a plan");
    expect(html).toContain("From the plan file");
    expect(html).toContain('data-testid="plan-open"');
  });

  

  

  

  it("GH-1102: in an OpenCode session the card names OpenCode, not Claude", () => {
    const html = renderToStaticMarkup(
      h(WithContext, { setup: () => SessionEngineContext.set(constant("opencode")), child: h(PermissionPanel, { part: request(), onRespond: () => {} }) }),
    );
    expect(html).toContain("OpenCode wants to use Bash");
    expect(html).toContain("No, and tell OpenCode what to do differently");
    expect(html).not.toContain("Claude");
  });

  

  
});

describe("edit before accept", () => {
  const edit = request({ tool: "Edit", input: { file_path: "/w/a.ts", old_string: "a", new_string: "b", replace_all: false }, suggestions: [] });
  const write = request({ tool: "Write", input: { file_path: "/w/b.ts", content: "x\n" }, suggestions: [] });

  it("shows the diff only (no duplicate raw content) for Edit and Write, with an Edit action", () => {
    for (const part of [edit, write]) {
      const html = renderToStaticMarkup(h(PermissionPanel, { part: part, onRespond: () => {} }));
      expect(html).toContain('data-testid="edit-diff"');
      expect(html).not.toContain("<textarea");
      expect(html).toMatch(/<button[^>]*aria-pressed="false"[^>]*>.*Edit content<\/button>/);
    }
  });

  it("noEdit hides Edit content and keeps the diff", () => {
    const html = renderToStaticMarkup(h(PermissionPanel, { part: { ...edit, noEdit: true }, onRespond: () => {} }));
    expect(html).toContain('data-testid="edit-diff"');
    expect(html).not.toContain("Edit content");
  });

  

  

  it("edited content becomes the full updatedInput; unchanged content sends none, like a normal Yes", () => {
    expect(editedInput(edit, "c")).toEqual({ file_path: "/w/a.ts", old_string: "a", new_string: "c", replace_all: false });
    expect(editedInput(write, "y\n")).toEqual({ file_path: "/w/b.ts", content: "y\n" });
    expect(editedInput(edit, "b")).toBeUndefined();
    expect(editedInput(request(), "anything")).toBeUndefined();
  });
});

describe("pendingPermission", () => {
  it("is the oldest unsettled request, cleared by its settlement event", () => {
    const ev = (seq: number, part: Part): Event => ({ type: "event", sessionId: "s", seq, part });
    let s = applyEvent(emptySession(), ev(1, request()));
    s = applyEvent(s, ev(2, request({ id: "r2", requestId: "r2" })));
    expect(pendingPermission(s)?.id).toBe("r1");
    s = applyEvent(s, ev(3, request({ settled: true, decision: "allow" })));
    expect(pendingPermission(s)?.id).toBe("r2");
    s = applyEvent(s, ev(4, request({ id: "r2", requestId: "r2", settled: true, decision: "deny" })));
    expect(pendingPermission(s)).toBeUndefined();
  });
});
