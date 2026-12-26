// Scenarios of the conformance suite. Each has one engine-neutral reference sequence, written by hand (not taken from any adapter), and the fixture each adapter replays.
import type { Feature } from "@claude-ui/protocol";
import type { AdapterName, Fixtures, Run } from "./drivers.ts";
import { FORK_SPEC, INLINE_PROMPT, STEER_PROMPT, STEER_TEXT } from "./drivers.ts";
import type { Optional, Pattern } from "./normalize.ts";

export type Variant = { adapters: AdapterName[]; steps: Pattern[] };

export type Scenario = {
  name: string;
  /** The support-table feature the scenario proves; none = every adapter must pass it. */
  feature?: Feature;
  fixtures: Fixtures;
  /** Adapters that have the feature but not this part of it, with the reason; their test is skipped. */
  without?: Partial<Record<AdapterName, string>>;
  /** The scenario answers permission requests itself (see OpenOptions). */
  manual?: boolean;
  /** The files a rewind restores, as the runtime reports them (see OpenOptions). */
  changed?: string[];
  play(run: Run): Promise<void>;
  /** The reference sequence; a list of variants when adapters legitimately show the same thing in different parts: each adapter may match only the variants that name it. */
  expected: Pattern[] | Variant[];
  /** What an adapter may add (a model that thinks first): step kinds, or patterns for a kind that is only optional in one place. */
  optional?: Optional[];
};

export const SCENARIOS: Scenario[] = [
  {
    name: "plain prompt",
    fixtures: { claude: "two-turn-text", opencode1: "text", opencode2: "rec-plain", codex: "plain" },
    play: (run) => run.prompt("hello"),
    expected: [{ kind: "user_text" }, { kind: "assistant_text" }],
    optional: ["thinking", "tool", "tool_result"],
  },
  {
    name: "tool call with result",
    fixtures: { claude: "tools-thinking-denied", opencode1: "edit", opencode2: "edit", codex: "edit" },
    play: (run) => run.prompt("change the file"),
    expected: [{ kind: "user_text" }, { kind: "tool", status: "done" }, { kind: "tool_result", error: false }],
    optional: ["thinking", "assistant_text", "tool", "tool_result", "permission"],
  },
  {
    name: "bash mode",
    feature: "shell",
    fixtures: { opencode1: "shell", opencode2: "shell", codex: "bash" },
    play: (run) => run.bash("echo e2e-ok"),
    // OpenCode 1 runs the command through its shell route, which records a Bash tool call: the web shows it as a Bash card. Claude, OpenCode 2 and Codex emit the `bash` part.
    expected: [
      { adapters: ["claude", "opencode2", "codex"], steps: [{ kind: "bash", status: "done", failed: false }] },
      { adapters: ["opencode1"], steps: [{ kind: "tool", tool: "Bash", status: "done" }, { kind: "tool_result", error: false }] },
    ],
  },
  {
    name: "permission request allowed once",
    feature: "permissions",
    manual: true,
    fixtures: { claude: "rec-permission", opencode1: "rec-permission", opencode2: "rec-permission", codex: "permission" },
    async play(run) {
      run.start("create the file conformance.txt");
      await run.waitFor("a permission request", (p) => p.type === "permission_request" && !p.settled);
      const ask = run.events.map((e) => e.part).find((p) => p.type === "permission_request")!;
      if (ask.type !== "permission_request" || !run.session.respond(ask.requestId, { decision: "allow" })) throw new Error("the request was not pending");
      await run.settle();
    },
    // Every adapter shows the call first, then the request that asks for it.
    expected: [{ kind: "user_text" }, { kind: "tool", tool: "Bash", status: "done" }, { kind: "permission", tool: "Bash", settled: true, decision: "allow" }, { kind: "tool_result", error: false }, { kind: "assistant_text" }],
    optional: ["thinking"],
  },
  {
    name: "question answered",
    feature: "questions",
    fixtures: { claude: "rec-question", opencode1: "rec-question", opencode2: "rec-question", codex: "question" },
    async play(run) {
      run.start("ask me whether I prefer red or blue");
      await run.waitFor("a question", (p) => p.type === "question" && !p.settled);
      const ask = run.events.map((e) => e.part).find((p) => p.type === "question")!;
      if (ask.type !== "question" || !run.session.answer(ask.requestId, { [ask.questions[0]!.question]: ask.questions[0]!.options[0]!.label })) throw new Error("the question was not pending");
      await run.settle();
    },
    expected: [{ kind: "user_text" }, { kind: "question", fields: 1, settled: true, answered: true }, { kind: "assistant_text" }],
    optional: ["thinking", "tool", "tool_result"],
  },
  {
    name: "interrupt ends the turn",
    feature: "interrupt",
    fixtures: { claude: "rec-interrupt", opencode1: "rec-interrupt", opencode2: "rec-interrupt", codex: "interrupt" },
    async play(run) {
      run.start("count slowly from 1 to 100");
      await run.waitFor("answer text", (p) => p.type === "assistant_text");
      await run.session.interrupt();
      await run.settle();
    },
    expected: [{ kind: "user_text" }, { kind: "assistant_text" }, { kind: "interrupted" }],
    optional: ["thinking"],
  },
];

// Subagent and inline task: the steps of the run show under the card or call, as children. The parent-level `tool_result` of the call and a second `assistant_text` (OpenCode 2 reports
// back in a second turn) are optional; so is the run's own prompt (Claude and OpenCode 1 show it, OpenCode 2 does not by design).
SCENARIOS.push(
  {
    name: "subagent run with child tool calls",
    feature: "subagents",
    fixtures: { claude: "rec-subagent", opencode1: "rec-subagent", opencode2: "rec-subagent", codex: "subagent" },
    async play(run) {
      run.start("have a subagent read notes.txt");
      // The answer of the session itself comes after the card ended (OpenCode 2: in a second turn after the subagent reported; its first turn already has a text before that).
      await run.waitFor("the answer after the subagent", () => {
        const done = run.events.findIndex((e) => e.part.type === "subagent" && e.part.status === "done");
        return done >= 0 && run.events.slice(done + 1).some((e) => e.part.type === "assistant_text" && !e.part.parentId);
      });
      await run.settle();
    },
    expected: [
      {
        adapters: ["claude", "opencode1"],
        steps: [
          { kind: "user_text", child: false },
          { kind: "subagent", status: "done" },
          { kind: "tool", tool: "Read", status: "done", child: true },
          { kind: "tool_result", error: false, child: true },
          { kind: "assistant_text", child: true },
          { kind: "assistant_text", child: false },
        ],
      },
      {
        // Codex reads a file with a command.
        adapters: ["codex"],
        steps: [
          { kind: "user_text", child: false },
          { kind: "subagent", status: "done" },
          { kind: "tool", tool: "Bash", status: "done", child: true },
          { kind: "tool_result", error: false, child: true },
          { kind: "assistant_text", child: true },
          { kind: "assistant_text", child: false },
        ],
      },
      {
        // OpenCode 2 reports back in a second turn: the text of the first turn, then the answer after the subagent's notice.
        adapters: ["opencode2"],
        steps: [
          { kind: "user_text", child: false },
          { kind: "subagent", status: "done" },
          { kind: "tool", tool: "Read", status: "done", child: true },
          { kind: "tool_result", error: false, child: true },
          { kind: "assistant_text", child: true },
          { kind: "assistant_text", child: false },
          { kind: "assistant_text", child: false },
        ],
      },
    ],
    optional: ["thinking", { kind: "user_text", child: true }, { kind: "tool_result", error: false, child: false }],
  },
  {
    name: "inline task with child tool calls",
    feature: "inlineTask",
    fixtures: { claude: "hand-inline-call", claudeInline: "rec-inline", opencode1: "hand-inline-call,rec-inline", opencode2: "hand-inline-call,rec-inline", codex: "inline-call,shell" },
    async play(run) {
      // The parent turn is a call of the `inline_task` tool that waits for its result (a stand-in for the daemon tool, which has no recording: hand-inline-call); the run is the recorded one. Codex: the recorded call itself runs it.
      run.start("use an inline task to read notes.txt");
      await run.waitFor("the inline_task call", (p) => p.type === "tool_call" && p.tool.endsWith("inline_task") && p.status === "running");
      const result = await run.inline(INLINE_PROMPT);
      if (result.status !== "done") throw new Error(`the inline task ended ${result.status}: ${result.error ?? result.text}`);
      if (run.adapter !== "codex") await run.session.interrupt();
      await run.settle();
    },
    expected: [
      { adapters: ["claude", "opencode1", "opencode2"], steps: [{ kind: "user_text", child: false }, { kind: "tool", tool: "mcp__claude-ui__inline_task", child: false }, { kind: "tool", tool: "Read", status: "done", child: true }, { kind: "tool_result", error: false, child: true }, { kind: "assistant_text", child: true }] },
      // Codex reads files with commands, and its recorded turn ends with the answer.
      { adapters: ["codex"], steps: [{ kind: "user_text", child: false }, { kind: "tool", tool: "mcp__claude-ui__inline_task", status: "done", child: false }, { kind: "assistant_text", child: true }, { kind: "tool", tool: "Bash", status: "done", child: true }, { kind: "tool_result", error: false, child: true }, { kind: "assistant_text", child: true }, { kind: "tool_result", error: false, child: false }, { kind: "assistant_text", child: false }] },
    ],
    optional: ["thinking", "interrupted", { kind: "tool", tool: "Bash", status: "done", child: true }],
  },
);

// Fork run, rewind and steering. A fork run: Claude forks by itself (the card and its children are in the recording); OpenCode starts it through the daemon `fork` tool's call of the engine,
// the parent turn being a held call of that tool (hand-fork-call) and the fork's own turn the recorded read (rec-inline). Codex: the recorded call itself runs it.
SCENARIOS.push(
  {
    name: "fork run with child tool calls",
    feature: "forkRun",
    fixtures: { claude: "fork-run", opencode1: "hand-fork-call,rec-inline", opencode2: "hand-fork-call,rec-inline", codex: "fork-call,shell" },
    async play(run) {
      run.start("fork a run that reads notes.txt");
      await run.waitFor("the fork call", (p) => p.type === "subagent" && p.agentType === "fork");
      await run.fork(FORK_SPEC);
      if (run.adapter === "claude") {
        // The parent answers after the fork's end notice, a turn the CLI starts itself: wait for it before the session settles.
        await run.waitFor("the answer after the fork run", () => {
          const done = run.events.findIndex((e) => e.part.type === "subagent" && e.part.status === "done");
          return done >= 0 && run.events.slice(done + 1).some((e) => e.part.type === "assistant_text" && !e.part.parentId);
        });
      } else if (run.adapter !== "codex") await run.session.interrupt();
      await run.settle();
    },
    expected: [
      { adapters: ["claude"], steps: [{ kind: "user_text", child: false }, { kind: "subagent", fork: true, status: "done" }, { kind: "tool", status: "done", child: true }, { kind: "tool_result", error: false, child: true }, { kind: "assistant_text", child: true }, { kind: "assistant_text", child: false }] },
      { adapters: ["codex"], steps: [{ kind: "user_text", child: false }, { kind: "subagent", fork: true, status: "done" }, { kind: "assistant_text", child: true }, { kind: "tool", tool: "Bash", status: "done", child: true }, { kind: "tool_result", error: false, child: true }, { kind: "assistant_text", child: true }] },
      { adapters: ["opencode1", "opencode2"], steps: [{ kind: "user_text", child: false }, { kind: "subagent", fork: true }, { kind: "tool", tool: "Read", status: "done", child: true }, { kind: "tool_result", error: false, child: true }, { kind: "assistant_text", child: true }] },
    ],
    optional: ["thinking", "interrupted", { kind: "user_text", child: true }, { kind: "tool", status: "done", child: true }, { kind: "tool_result", error: false, child: true }, { kind: "assistant_text", child: false }, { kind: "tool_result", error: false, child: false }],
  },
  {
    name: "rewind the conversation to a prompt",
    feature: "rewind",
    fixtures: { claude: "two-turn-text", opencode1: "text,text", opencode2: "rec-plain,rec-plain", codex: "plain,plain" },
    async play(run) {
      await run.prompt("first");
      await run.prompt("second");
      const second = run.events.map((e) => e.part).filter((p) => p.type === "user_text" && !p.parentId).at(-1)!;
      const turn = run.events.map((e) => e.part).filter((p) => p.type === "turn_result").at(-1)!;
      const preview = await run.session.previewRewind(second.id);
      if (preview.modes && !preview.modes.includes("conversation")) throw new Error(`no conversation rewind: ${preview.modes}`);
      await run.session.rewind(second.id, "conversation");
      // OpenCode cuts at the message the daemon names: it must be the rewound prompt (the part alone would not show a wrong cut).
      if (run.adapter === "codex") {
        // Codex cuts at a turn.
        const cuts = run.requests(/^thread\/revert$/) as { beforeTurnId: string }[];
        if (cuts.length !== 1 || `turn:${cuts[0]!.beforeTurnId}` !== turn.id) throw new Error(`the revert cut at ${JSON.stringify(cuts)}, not at ${turn.id}`);
      } else if (run.adapter !== "claude") {
        const cuts = run.requests(/\/revert(\/stage)?$/);
        if (cuts.length !== 1 || (cuts[0] as { messageID?: string }).messageID !== second.id) throw new Error(`the revert cut at ${JSON.stringify(cuts)}, not at ${second.id}`);
      }
    },
    // The second prompt and its answer are cut, the first stay; the marker follows them.
    expected: [{ kind: "user_text" }, { kind: "assistant_text" }, { kind: "rewind" }],
    optional: ["thinking", "tool", "tool_result"],
  },
  {
    name: "steering message while a turn runs",
    feature: "steering",
    manual: true,
    fixtures: { claude: "rec-steer", opencode1: "rec-steer", opencode2: "rec-steer", codex: "steer-ask" },
    async play(run) {
      run.start(STEER_PROMPT);
      await run.waitFor("a permission request", (p) => p.type === "permission_request" && !p.settled);
      // The turn runs (held by the request): a prompt is a steering message to it.
      run.session.prompt(STEER_TEXT);
      const ask = run.events.map((e) => e.part).find((p) => p.type === "permission_request")!;
      if (ask.type !== "permission_request" || !run.session.respond(ask.requestId, { decision: "allow" })) throw new Error("the request was not pending");
      await run.settle();
    },
    // One turn: the steering message shows as a second prompt in it, and the turn ends with an answer, no interrupt, no failure.
    expected: [{ kind: "user_text" }, { kind: "tool", tool: "Bash", status: "done" }, { kind: "permission", tool: "Bash", settled: true, decision: "allow" }, { kind: "user_text" }, { kind: "tool_result", error: false }, { kind: "assistant_text" }],
    optional: ["thinking", "assistant_text"],
  },
  {
    name: "steering message while the answer streams",
    feature: "steering",
    fixtures: { claude: "rec-interrupt", opencode1: "rec-interrupt", opencode2: "rec-interrupt", codex: "interrupt" },
    async play(run) {
      // No request holds the turn: the session is running, and a prompt is a steering message to it.
      run.start("count slowly from 1 to 100");
      await run.waitFor("answer text", (p) => p.type === "assistant_text");
      run.session.prompt(STEER_TEXT);
      await run.session.interrupt();
      await run.settle();
    },
    expected: [{ kind: "user_text" }, { kind: "assistant_text" }, { kind: "user_text" }, { kind: "interrupted" }],
    optional: ["thinking", "assistant_text", "interrupted"],
  },
  {
    name: "inline task whose run starts before its call shows",
    feature: "inlineTask",
    without: { codex: "Codex sends the item of a call before the call." },
    fixtures: { claude: "hand-inline-call", claudeInline: "rec-inline", opencode1: "hand-inline-slow,hand-inline-call", opencode2: "hand-inline-slow,hand-inline-call" },
    async play(run) {
      // The run's turn is the first script (hand-inline-slow: rec-inline with a pause), the parent's the second. The run starts and runs on after the engine gave up waiting for the call (about a second): its first steps are held and shown under the call when it appears.
      const result = run.inline(INLINE_PROMPT);
      await new Promise((r) => setTimeout(r, 1300));
      run.start("use an inline task to read notes.txt");
      await run.waitFor("the inline_task call", (p) => p.type === "tool_call" && p.tool.endsWith("inline_task") && p.status === "running");
      const done = await result;
      if (done.status !== "done") throw new Error(`the inline task ended ${done.status}: ${done.error ?? done.text}`);
      // The held steps come out under the call from their first appearance (the last state of a part alone would hide a missing link).
      const orphan = run.events.find((e) => e.part.type === "tool_call" && e.part.tool === "Read" && !e.part.parentId);
      if (orphan) throw new Error(`a step of the run showed without its call: ${JSON.stringify(orphan.part)}`);
      await run.session.interrupt();
      await run.settle();
    },
    expected: [
      { kind: "user_text", child: false },
      { kind: "tool", tool: "mcp__claude-ui__inline_task", child: false },
      { kind: "tool", tool: "Read", status: "done", child: true },
      { kind: "tool_result", error: false, child: true },
      { kind: "assistant_text", child: true },
    ],
    optional: ["thinking", "interrupted"],
  },
);

// Background subagent and file rewind. A background subagent: the call returns at once, the card runs until the child ended, and the parent reports back in a turn the engine did not start
// by a prompt (Claude: the CLI starts it; OpenCode 1 answers in the same busy period, OpenCode 2 and Codex in a second turn). File rewind: the engine asks its runtime to restore the files of a prompt.
SCENARIOS.push(
  {
    name: "background subagent reports back",
    feature: "backgroundSubagents",
    fixtures: { claude: "rec-subagent-bg", opencode1: "rec-subagent-bg", opencode2: "rec-subagent", codex: "subagent-bg" },
    async play(run) {
      run.start("have a background subagent read notes.txt");
      // The answer after the card ended is the report-back: the session may be idle before it (Claude, OpenCode 1), so settle only after it.
      await run.waitFor("the report after the background subagent", () => {
        const done = run.events.findIndex((e) => e.part.type === "subagent" && e.part.status === "done");
        return done >= 0 && run.events.slice(done + 1).some((e) => e.part.type === "assistant_text" && !e.part.parentId);
      });
      await run.settle();
      // The card runs until the child ended: judged by first emissions (the final state alone shows `done` either way). No child step comes after the card ended, and the card showed `running` before.
      const parts = run.events.map((e) => e.part);
      const ended = parts.findIndex((p) => p.type === "subagent" && p.status !== "running" && p.status !== "pending");
      const lastChild = parts.reduce((last, p, i) => (p.parentId ? i : last), -1);
      if (ended < 0 || lastChild < 0) throw new Error(`no ended card (${ended}) or no child step (${lastChild})`);
      if (!parts.slice(0, ended).some((p) => p.type === "subagent" && p.status === "running")) throw new Error("the card never showed running");
      if (lastChild > ended) throw new Error(`the card ended (event ${ended}) before the child's last step (event ${lastChild})`);
    },
    expected: [
      {
        adapters: ["claude", "opencode1", "opencode2"],
        steps: [
          { kind: "user_text", child: false },
          { kind: "subagent", status: "done", fork: false },
          { kind: "tool", tool: "Read", status: "done", child: true },
          { kind: "tool_result", error: false, child: true },
          { kind: "assistant_text", child: true },
          { kind: "assistant_text", child: false },
        ],
      },
      {
        // Codex reads a file with a command.
        adapters: ["codex"],
        steps: [
          { kind: "user_text", child: false },
          { kind: "subagent", status: "done", fork: false },
          { kind: "tool", tool: "Bash", status: "done", child: true },
          { kind: "tool_result", error: false, child: true },
          { kind: "assistant_text", child: true },
          { kind: "assistant_text", child: false },
        ],
      },
    ],
    optional: ["thinking", { kind: "assistant_text", child: false }, { kind: "tool_result", error: false, child: false }, { kind: "user_text", child: true }],
  },
  {
    name: "rewind the files and the conversation to a prompt",
    feature: "fileRewind",
    fixtures: { claude: "two-turn-text", opencode1: "text,text", opencode2: "rec-plain,rec-plain" },
    changed: ["notes.txt"],
    async play(run) {
      await run.prompt("first");
      await run.prompt("second");
      const second = run.events.map((e) => e.part).filter((p) => p.type === "user_text" && !p.parentId).at(-1)!;
      const preview = await run.session.previewRewind(second.id);
      if (preview.filesChanged.join() !== "notes.txt") throw new Error(`the preview lists ${JSON.stringify(preview.filesChanged)}, not notes.txt`);
      if (preview.modes && !preview.modes.includes("both")) throw new Error(`no rewind of files with the conversation: ${preview.modes}`);
      await run.session.rewind(second.id, "both");
      // The runtime was told to restore the files of the rewound prompt, not another one.
      if (run.filesRestored().join() !== second.id) throw new Error(`the files restored for ${JSON.stringify(run.filesRestored())}, not for ${second.id}`);
    },
    expected: [{ kind: "user_text" }, { kind: "assistant_text" }, { kind: "rewind" }],
    optional: ["thinking", "tool", "tool_result"],
  },
);

// Background inline task (GH-1075): the run goes on after the call returned; its end shows as the call's final result and goes into the conversation as a notice (Claude, Codex and OpenCode 1 start a
// turn for it once the parent's turn ended; OpenCode 2 queues it for the server to do so). The parent's turn is the held call of the inline_task scenario; the run is the recorded one.
SCENARIOS.push({
  name: "background inline task ends with the call's final result and a notice",
  feature: "inlineTask",
  fixtures: { claude: "hand-inline-bg-call", claudeInline: "rec-inline", opencode1: "hand-inline-bg-call,rec-inline,inline-notice", opencode2: "hand-inline-bg-call,rec-inline", codex: "inline-bg-call,shell,plain" },
  async play(run) {
    run.start("use an inline task to read notes.txt");
    // OpenCode: the call has completed with the placeholder naming the task id (the run finds its call by it).
    await run.waitFor("the inline_task call", (p) => p.type === "tool_call" && p.tool.endsWith("inline_task"));
    const result = await run.inlineBackground(INLINE_PROMPT);
    if (result.status !== "done") throw new Error(`the inline task ended ${result.status}: ${result.error ?? result.text}`);
    // The card: the call's own result part, replaced by the run's final result.
    await run.waitFor("the final result of the call", (p) => p.type === "tool_result" && !p.parentId && String(p.output).includes('"background":true') && String(p.output).includes('"status":"done"'));
    await run.session.interrupt();
    await run.waitUntil("the end notice", () => run.notices().length > 0);
    const [notice] = run.notices();
    for (const want of ["<task-type>inline_task</task-type>", "<status>completed</status>", "<result>"]) if (!notice!.includes(want)) throw new Error(`the notice lacks ${want}: ${notice}`);
  },
  expected: [
    { adapters: ["claude", "opencode1", "opencode2"], steps: [
        { kind: "user_text", child: false },
        { kind: "tool", tool: "mcp__claude-ui__inline_task", child: false },
        { kind: "tool", tool: "Read", status: "done", child: true },
        { kind: "tool_result", error: false, child: true },
        { kind: "assistant_text", child: true },
        { kind: "tool_result", error: false, child: false },
      ] },
    // Codex reads files with commands.
    { adapters: ["codex"], steps: [
        { kind: "user_text", child: false },
        { kind: "tool", tool: "mcp__claude-ui__inline_task", child: false },
        { kind: "assistant_text", child: true },
        { kind: "tool", tool: "Bash", status: "done", child: true },
        { kind: "tool_result", error: false, child: true },
        { kind: "assistant_text", child: true },
        { kind: "tool_result", error: false, child: false },
      ] },
  ],
  optional: ["thinking", "interrupted", { kind: "assistant_text", child: false }, { kind: "user_text", child: true }],
});
