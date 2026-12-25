// @module-tag user-visible
import { describe, expect, it } from "vitest";
import type { Part } from "@claude-ui/protocol";
import { applyEvent, emptySession, withArtifacts, withPage, withSubscribe, type SessionView } from "./store.ts";
import { sessionArtifacts } from "./artifacts.ts";
import { latestPlan, latestPlanCall, planOfPart } from "./viewer.ts";

const URL1 = "https://claude.ai/artifact/abc123";
const pub = (id: string, input: Record<string, unknown>, endedAt?: number, status: "done" | "running" = "done"): Part => ({ type: "tool_call", id, toolUseId: id, tool: "Artifact", input, status, ...(endedAt !== undefined && { endedAt }) });
const res = (id: string, output: string): Part => ({ type: "tool_result", id: `${id}:result`, toolUseId: id, output, isError: false });
const view = (parts: Part[], aux: Part[] = []): SessionView => ({ ...emptySession(), order: parts.map((p) => p.id), parts: new Map(parts.map((p) => [p.id, p])), aux: aux.map((part, i) => ({ part, pos: i + 1 })) });

describe("sessionArtifacts", () => {
  it("lists done publishes newest first, aux (older) after the loaded ones", () => {
    const rows = sessionArtifacts(view([pub("p3", { file_path: "/w/c.html" }, 3000)], [pub("p1", { file_path: "/w/a.html", title: "Report" }, 1000), pub("p2", { file_path: "/w/b.md" }, 2000)]));
    expect(rows.map((r) => r.partId)).toEqual(["p3", "p2", "p1"]);
    expect(rows[2]).toMatchObject({ title: "Report", fileName: "a.html", at: 1000, previewable: true });
    expect(rows[1]).toMatchObject({ fileName: "b.md", previewable: false });
  });

  it("one row per artifact: the newest publish of a claude.ai URL, else input.url, else file_path", () => {
    const rows = sessionArtifacts(view([], [pub("a1", { file_path: "/w/chart.html" }), res("a1", `ok ${URL1}`), pub("a2", { file_path: "/w/other.html" }), pub("a3", { file_path: "/w/chart2.html" }), res("a3", `ok ${URL1}`), pub("b1", { url: "https://claude.ai/artifact/zzz", file_path: "/w/x.html" }), pub("b2", { url: "https://claude.ai/artifact/zzz", file_path: "/w/y.html" }), pub("c1", { file_path: "/w/same.html" }), pub("c2", { file_path: "/w/same.html" })]));
    expect(rows.map((r) => r.partId)).toEqual(["c2", "b2", "a3", "a2"]);
    expect(rows.find((r) => r.partId === "a3")!.url).toBe(URL1);
  });

  it("skips running publishes, other actions and asset uploads; a type_url create is listed without preview", () => {
    const rows = sessionArtifacts(view([pub("r", { file_path: "a.html" }, undefined, "running"), pub("q", { action: "quickstart" }), pub("u", { asset: true, file_path: "a.png" }), pub("t", { type_url: "https://x/y", title: "Deck" }), { type: "tool_call", id: "d", toolUseId: "d", tool: "ArtifactData", input: {}, status: "done" }]));
    expect(rows).toEqual([expect.objectContaining({ partId: "t", title: "Deck", previewable: false })]);
  });

  it("ignores a result of another call", () => {
    expect(sessionArtifacts(view([pub("p", { file_path: "a.html" }), res("zz", URL1)]))[0]!.url).toBeUndefined();
  });
});

let seq = 0;
const feed = (s: SessionView, part: Part, pos?: number) => applyEvent(s, { type: "event", sessionId: "s", seq: ++seq, part, ...(pos !== undefined && { pos }) });
const text = (id: string, t = "x") => ({ type: "assistant_text", id, text: t, streaming: true }) as Part;
const call = (id: string, tool: string, input: unknown, status = "done") => ({ type: "tool_call", id, toolUseId: id, tool, input, status }) as Part;
/** `Map.prototype.get` calls made by `f`. */
const reads = (f: () => void) => {
  const get = Map.prototype.get;
  let n = 0;
  Map.prototype.get = function (this: Map<unknown, unknown>, k: unknown) { n++; return get.call(this, k); };
  try { f(); } finally { Map.prototype.get = get; }
  return n;
};

describe("artifacts and plan", () => {
  it("GH-1170: a streamed update reads few parts and gives the same rows", { tags: ["regression"] }, () => {
    let s = emptySession();
    for (let i = 0; i < 5000; i++) s = feed(s, text(`t${i}`));
    s = feed(feed(feed(feed(s, call("a", "Artifact", { file_path: "/a.html" })), res("a", "ok")), call("p", "ExitPlanMode", { plan: "# P" })), text("live"));
    const rows = sessionArtifacts(s);
    const plan = latestPlan(s);
    s = feed(s, text("live", "more"));
    let again: unknown;
    expect(reads(() => (again = sessionArtifacts(s)))).toBeLessThan(50);
    expect(again).toBe(rows);
    expect(reads(() => latestPlan(s))).toBeLessThan(50);
    expect(latestPlan(s)).toBe(plan);
  });
  const full = (s: SessionView) => ({ ...s, order: [...s.order] });
  const same = (s: SessionView) => {
    expect(sessionArtifacts(s)).toEqual(sessionArtifacts(full(s)));
    expect(latestPlan(s)).toEqual(latestPlan(full(s)));
    expect(latestPlanCall(s)).toEqual(latestPlanCall(full(s)));
    for (const p of s.parts.values()) if (p.type === "tool_call") expect(planOfPart(s, p)).toEqual(planOfPart(full(s), p));
  };
  it("equal the full walk after every kind of store change", () => {
    const F = "/home/u/.claude/plans/a.md";
    let s = emptySession();
    const steps: [(s: SessionView) => SessionView, number, string | undefined][] = [
      [(s) => feed(s, call("a1", "Artifact", { file_path: "/a.html" }, "running")), 0, undefined],
      [(s) => feed(s, call("a1", "Artifact", { file_path: "/a.html" })), 1, undefined],
      [(s) => feed(s, res("a1", "https://claude.ai/artifact/abc123")), 1, undefined],
      [(s) => feed(s, text("t1")), 1, undefined],
      [(s) => feed(s, call("w", "Write", { file_path: F, content: "one" }, "running")), 1, undefined],
      [(s) => feed(s, call("w", "Write", { file_path: F, content: "one" })), 1, undefined],
      [(s) => feed(s, call("p1", "ExitPlanMode", {}, "running")), 1, "one"],
      [(s) => feed(s, { type: "permission_request", id: "r1", requestId: "r1", toolUseId: "p1", tool: "ExitPlanMode", input: {}, plan: "asked", suggestions: [], settled: false } as Part), 1, "asked"],
      [(s) => feed(s, { type: "user_text", id: "u2", text: "go", images: [] } as Part), 1, "asked"],
      [(s) => feed(s, call("e", "Edit", { file_path: F, old_string: "one", new_string: "two" })), 1, "asked"],
      [(s) => feed(s, call("p2", "ExitPlanMode", {})), 1, "two"],
      [(s) => ({ ...s, planDirs: ["/other"] }), 1, "asked"],
      [(s) => ({ ...s, planDirs: undefined }), 1, "two"],
      [(s) => feed(s, call("a2", "Artifact", { file_path: "/b.html" })), 2, "two"],
      [(s) => feed(s, { type: "rewind", id: "rw", userMessageId: "u2" } as Part), 1, "asked"],
      [(s) => feed(s, { type: "retract", id: "rt", partIds: ["r1"] } as Part), 1, "one"],
      [(s) => ({ ...s, older: { before: "c", pos: 5 } }), 1, "one"],
      [(s) => withArtifacts(s, "c", [{ part: call("a0", "Artifact", { file_path: "/z.html" }), pos: 1 }]), 2, "one"],
      [(s) => feed(s, res("a0", "https://claude.ai/artifact/zzz")), 2, "one"],
      [(s) => withPage(s, "c", { parts: [call("a0", "Artifact", { file_path: "/z.html" }), call("a00", "Artifact", { file_path: "/y.html" })] } as never), 3, "one"],
      [(s) => withSubscribe(s, { logEpoch: "n", seq: ++seq, session: {}, snapshot: { heads: [], attentionSeq: 0, page: { parts: [call("p9", "ExitPlanMode", { plan: "new" })] }, aux: [] } } as never) as SessionView, 0, "new"],
    ];
    steps.forEach(([step, rows, plan], i) => {
      s = step(s);
      same(s);
      expect([i, sessionArtifacts(s).length, latestPlan(s)]).toEqual([i, rows, plan]);
    });
  });
});
