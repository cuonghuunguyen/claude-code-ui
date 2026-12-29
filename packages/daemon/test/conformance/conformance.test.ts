// @module-tag contract
// Engine conformance suite (ADR 0012): every adapter replays recorded fixtures through a whole Session, and the Parts it emits must have the structure of one
// engine-neutral reference sequence per scenario. A feature the adapter's support table marks as a gap is skipped, the reason in the test name.
import { describe, expect, it } from "vitest";
import { FLAG_OF, gapReason, isSupported, type Feature } from "@claude-ui/protocol";
import { DRIVERS } from "./drivers.ts";
import { compare, normalize, type Pattern } from "./normalize.ts";
import { CHECKS, PROOFS } from "./proofs.ts";
import { SCENARIOS, type Variant } from "./scenarios.ts";

// A feature without a proof is a feature no suite run covers (ADR 0012): every proof must name a scenario of its feature, a check of this file, or give the reason it has none.
describe("every table feature has a proof", () => {
  const checks: string[] = Object.values(CHECKS);
  for (const [feature, proof] of Object.entries(PROOFS) as [Feature, (typeof PROOFS)[Feature]][]) {
    it(feature, () => {
      if ("scenario" in proof) expect(SCENARIOS.filter((s) => s.name === proof.scenario).map((s) => s.feature)).toEqual([feature]);
      else if ("check" in proof) expect(checks).toContain(proof.check);
      else expect(proof.flagOnly.trim()).not.toBe("");
    });
  }
  it("each scenario with a feature is the proof of that feature or an extra one", () => {
    for (const s of SCENARIOS) if (s.feature) expect(PROOFS[s.feature], s.name).toBeDefined();
  });
  it("each check is the proof of a feature", () => {
    const named = Object.values(PROOFS).flatMap((p) => ("check" in p ? [p.check] : []));
    expect(named.sort()).toEqual(Object.values(CHECKS).sort());
  });
});

/** Every part in order of its first event as `type:id` (`<parent id` for a child), `*n` = n events: names the part a step came from when a run fails. */
const partIds = (events: { part: { type: string; id: string; parentId?: string } }[]) => {
  const seen = new Map<string, number>();
  for (const { part: p } of events) seen.set(`${p.type}:${p.id}${p.parentId ? `<${p.parentId}` : ""}`, (seen.get(`${p.type}:${p.id}${p.parentId ? `<${p.parentId}` : ""}`) ?? 0) + 1);
  return [...seen].map(([k, n]) => (n > 1 ? `${k}*${n}` : k)).join(" ");
};

const until = async (what: string, done: () => boolean) => {
  for (const end = Date.now() + 10_000; !done(); await new Promise((r) => setTimeout(r, 10))) if (Date.now() > end) throw new Error(`${what} did not come`);
};

describe.each(DRIVERS)("$label", (driver) => {
  for (const scenario of SCENARIOS) {
    const gap = (scenario.feature && gapReason(driver.support[scenario.feature])) ?? scenario.without?.[driver.adapter];
    (gap ? it.skip : it)(gap ? `${scenario.name} (gap: ${gap})` : scenario.name, async () => {
      const run = await driver.open(scenario.fixtures, { manual: scenario.manual, changed: scenario.changed });
      try {
        await scenario.play(run);
        const steps = normalize(run.events);
        const variants: Pattern[][] = scenario.expected.length > 0 && "steps" in scenario.expected[0]! ? (scenario.expected as Variant[]).filter((v) => v.adapters.includes(driver.adapter)).map((v) => v.steps) : [scenario.expected as Pattern[]];
        const differences = variants.map((v) => compare(steps, v, scenario.optional));
        expect(differences.some((d) => d === undefined), `${differences.join(" | ")}\nactual: ${JSON.stringify(steps)}\nparts: ${partIds(run.events)}`).toBe(true);
      } finally {
        await run.close();
      }
    }, 30_000);
  }

  // Allow and retry needs a call auto mode denied; no recording has one, so the table entry is proven by what the engine does with a call it never denied.
  it(CHECKS.deniedRetry, async () => {
    const run = await driver.open({});
    try {
      const gap = gapReason(driver.support.deniedRetry);
      const call = () => run.session.allowDenied("never-denied");
      if (gap) expect(call).toThrow(expect.objectContaining({ code: "unsupported", message: gap }));
      else expect(call).toThrow(expect.objectContaining({ code: "unknown_call" }));
    } finally {
      await run.close();
    }
  });

  it(CHECKS.agents, async () => {
    const run = await driver.open({});
    try {
      const reason = gapReason(driver.support.agents);
      if (reason) {
        await expect(run.session.setAgent("build")).rejects.toMatchObject({ code: "unsupported", message: reason });
        await expect(run.session.refreshAgents()).rejects.toMatchObject({ code: "unsupported", message: reason });
      } else {
        await run.session.refreshAgents();
        await until("the agents part", () => run.events.some((e) => e.part.type === "agents" && !e.part.failed && e.part.agents.length > 0));
      }
    } finally {
      await run.close();
    }
  });

  it(CHECKS.effort, async () => {
    const run = await driver.open({ claude: "two-turn-text", opencode1: "text", opencode2: "rec-plain" });
    try {
      await run.prompt("hello");
      const reason = gapReason(driver.support.effort);
      if (reason) await expect(run.session.setEffort("low")).rejects.toThrow(reason);
      else {
        await run.session.setEffort("low");
        await until("the effort part", () => run.events.some((e) => e.part.type === "session_effort" && e.part.effort === "low"));
      }
    } finally {
      await run.close();
    }
  });

  it(CHECKS.contextUsage, async () => {
    const run = await driver.open({ claude: "two-turn-text", opencode1: "text", opencode2: "rec-plain" });
    try {
      await run.prompt("hello");
      if (gapReason(driver.support.contextUsage)) expect(run.events.some((e) => e.part.type === "context_usage")).toBe(false);
      else await until("the context usage part", () => run.events.some((e) => e.part.type === "context_usage"));
    } finally {
      await run.close();
    }
  });

  // Claude and Codex name a command once, and Claude may offer it as an alias (`/review` of `code-review`).
  for (const name of ["review", "goal"] as const)
    it(CHECKS[name], async () => {
      // Claude and OpenCode run their own command from a prompt; Codex's is a call of the daemon.
      const run = await driver.open({ codex: name });
      try {
        const commands = () => run.events.flatMap((e) => (e.part.type === "commands" ? e.part.commands : []));
        const listed = () => commands().some((c) => c.name === name || c.aliases?.includes(name));
        if (!gapReason(driver.support[name])) await until(`the /${name} command`, listed);
        else {
          await until("the commands part", () => commands().length > 0);
          expect(listed()).toBe(false);
        }
        if (driver.adapter === "codex") {
          // `/goal` is no turn of its own.
          run.start(name === "review" ? "/review" : "/goal tidy up");
          await run.waitUntil(`the turn of /${name}`, () => run.events.some((e) => e.part.type === "turn_result"));
          expect(run.requests(name === "review" ? /^review\/start$/ : /^thread\/goal\/set$/)).toHaveLength(1);
          expect(run.events.some((e) => e.part.type === "assistant_text")).toBe(true);
        }
      } finally {
        await run.close();
      }
    });

  it("capability flags of the support table follow it", async () => {
    const run = await driver.open({});
    try {
      expect(run.engine.support).toBe(driver.support);
      for (const [feature, flag] of Object.entries(FLAG_OF)) expect(run.engine.capabilities[flag as keyof typeof run.engine.capabilities], `${flag} of ${feature}`).toBe(isSupported(driver.support[feature as Feature]));
    } finally {
      await run.close();
    }
  });
});
