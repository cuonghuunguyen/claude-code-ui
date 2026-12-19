// @module-tag user-visible
import { ASSISTANT_ORIGIN, type SessionListItem } from "@claude-ui/protocol";
import { describe, expect, it } from "vitest";
import type { Waiting } from "./focus.ts";
import { fromAssistant, promptPreview, watchedRequests, watchedSessions } from "./assistant-requests.ts";

const item = (id: string, over: Partial<SessionListItem> = {}): SessionListItem => ({ id, cwd: "/p", title: id, state: "idle", model: "m", permissionMode: "default", effort: "default", permissionModes: [], lastActivity: 0, archived: false, transcript: true, ...over });
const wait = (sessionId: string, id: string): Waiting => ({ sessionId, part: { type: "question", id, requestId: id, questions: [] } as never, since: 1 });

describe("watchedRequests", () => {
  it("keeps only requests of sessions watched by this Assistant session, in order", () => {
    const list = [item("a", { watchedBy: "as1" }), item("b", { watchedBy: "as2" }), item("c"), item("d", { watchedBy: "as1" }), item("e", { watchedBy: "as1", archived: true })];
    const waiting = [wait("a", "r1"), wait("b", "r2"), wait("c", "r3"), wait("d", "r4"), wait("e", "r5")];
    expect(watchedRequests(list, waiting, "as1").map((w) => w.part.id)).toEqual(["r1", "r4"]);
    expect(watchedRequests(list, waiting, "none")).toEqual([]);
  });
});

describe("watchedSessions", () => {
  it("lists this Assistant's sessions, waiting first, then running, then recent", () => {
    const list = [item("old", { watchedBy: "as1", lastActivity: 1 }), item("run", { watchedBy: "as1", state: "running", lastActivity: 2 }), item("new", { watchedBy: "as1", lastActivity: 9, archived: true }), item("ask", { watchedBy: "as1", state: "needs_input", lastActivity: 0 }), item("x", { watchedBy: "as2" }), item("y")];
    expect(watchedSessions(list, "as1").map((s) => s.id)).toEqual(["ask", "run", "new", "old"]);
    expect(watchedSessions(list, "as1", (s) => (s.id === "old" ? "needs_input" : s.state))[0]!.id).toBe("old");
    expect(watchedSessions(list, "none")).toEqual([]);
  });
});

describe("fromAssistant", () => {
  it("strips the marker and ignores other prompts", () => {
    expect(fromAssistant(`${ASSISTANT_ORIGIN}run tests`)).toBe("run tests");
    expect(fromAssistant("run tests")).toBeUndefined();
    expect(fromAssistant(` ${ASSISTANT_ORIGIN}x`)).toBeUndefined();
  });
});

describe("promptPreview", () => {
  it("drops the Assistant marker and keeps ordinary prompts as they are", () => {
    expect(promptPreview(`${ASSISTANT_ORIGIN}fix the build`)).toBe("fix the build");
    expect(promptPreview("fix the build")).toBe("fix the build");
  });
});
