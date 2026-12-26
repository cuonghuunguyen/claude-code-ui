// One tool-less prompt on Codex (docs/spec.md "Commit box"): one turn of a closed thread that only this process knows. It is in no list and in no file of Codex.
import type { CodexAccounts } from "./codex-account.ts";
import { learnSecrets } from "./codex-config.ts";
import { levelsOf } from "./codex-engine.ts";
import { START_POLICY } from "./codex-modes.ts";
import { Run, runThread } from "./codex-run.ts";
import type { CodexServer } from "./codex-server.ts";
import { INLINE_TIMEOUT_MS } from "./inline-types.ts";
import type { OneShotRequest } from "./opencode-oneshot.ts";

type Json = Record<string, any>;

/**
 * What makes the thread closed. `isolatedDynamicTools` alone gives the model no tool, no skill, no AGENTS.md and no MCP server, and runs no `notify` program
 * (measured with 0.179.0). It is an experimental field: the rest closes the same again, one by one. Without the first one, `$name` in a diff would add that skill of the user.
 */
const CLOSED = { ephemeral: true, isolatedDynamicTools: true, dynamicTools: [], environments: [], developerInstructions: "", ...START_POLICY } as const;
const CLOSED_CONFIG = {
  "agents.enabled": false,
  "features.multi_agent": false,
  "features.multi_agent_v2": false,
  "features.goals": false,
  "features.memories": false,
  "features.image_generation": false,
  "features.view_image": false,
  "features.shell_tool": false,
  "features.apps": false,
  "features.plugins": false,
  "features.hooks": false,
  "features.default_mode_request_user_input": false,
  notify: [],
  web_search: "disabled",
  include_permissions_instructions: false,
  include_environment_context: false,
  project_doc_max_bytes: 0,
  "skills.include_instructions": false,
  suppress_unstable_features_warning: true,
};

/** A commit message needs no long thinking: `low` when the model has it, else its default. Unknown models keep the effort of the configuration. */
async function effortOf(server: CodexServer, model: string | undefined): Promise<string | undefined> {
  const { data } = await server.request<{ data: Json[] }>("model/list", {}).catch(() => ({ data: [] }));
  const row = data.find((m) => (model ? m.model === model : m.isDefault));
  return levelsOf(row).includes("low") ? "low" : (row?.defaultReasoningEffort as string | undefined);
}

type Accounts = Pick<CodexAccounts, "learn" | "forget" | "check" | "failure" | "redact">;

/** `EngineCatalogue.oneShot` of Codex. `model` "": the one of its configuration. */
export async function codexOneShot(server: CodexServer, accounts: Accounts, o: OneShotRequest): Promise<string> {
  let threadId: string | undefined;
  let ran = false;
  const go = () => {
    if (o.signal.aborted) throw new Error("cancelled");
  };
  /** The closed thread, with a login. The diff is not part of it: it goes nowhere when the login is missing. */
  const open = async () => {
    go();
    const { config } = await server.request<{ config?: Json }>("config/read", { cwd: o.cwd });
    learnSecrets(server, o.cwd, config?.mcp_servers);
    const effort = await effortOf(server, o.model || config?.model);
    go();
    const mcp_servers = Object.fromEntries(Object.keys(config?.mcp_servers ?? {}).map((name) => [name, { enabled: false }]));
    const { thread, modelProvider } = await server.request<{ thread: { id: string }; modelProvider?: unknown }>("thread/start", {
      cwd: o.cwd,
      ...CLOSED,
      baseInstructions: o.system,
      ...(o.model && { model: o.model }),
      config: { ...CLOSED_CONFIG, mcp_servers, ...(effort && { model_reasoning_effort: effort }) },
    });
    threadId = thread.id;
    accounts.learn(threadId, modelProvider);
    await accounts.check(threadId, o.cwd);
    return threadId;
  };
  const opening = open();
  try {
    // A cancel does not wait for a slow answer of Codex.
    const id = await Promise.race([opening, new Promise<never>((_, no) => o.signal.addEventListener("abort", () => no(new Error("cancelled")), { once: true }))]);
    go();
    ran = true;
    return await turn(server, accounts, id, o);
  } catch (err) {
    throw new Error(accounts.redact((err as Error).message));
  } finally {
    const letGo = () => {
      if (threadId) accounts.forget(threadId);
      if (threadId && !ran && server.running()) server.request("thread/unsubscribe", { threadId }).catch(() => {});
    };
    void opening.then(letGo, letGo);
  }
}

async function turn(server: CodexServer, accounts: Accounts, threadId: string, o: OneShotRequest): Promise<string> {
  const run = new Run("dontAsk");
  let failure: string | undefined;
  let detach = () => {};
  const host = {
    server,
    open: () => {
      detach = server.attach(threadId, {
        notify(method, p, from) {
          if (from !== threadId) return;
          if (method === "turn/completed" && p.turn.status === "failed") failure = accounts.failure(threadId, p.turn.error);
          run.feed(method, p);
        },
        // Refused, as every request that nobody handles.
        ask: () => false,
        ran: (turnId) => turnId === run.turnId,
        ended: (err) => (run.settle({ status: "error", error: err.message }), run.finished()),
      });
    },
    stop: async () => {
      await run.seen;
      if (!run.isQuiet) await server.request("turn/interrupt", { threadId, turnId: run.turnId }).catch(() => {});
    },
    shut: () => detach(),
  };
  const end = await runThread(host, { threadId, signal: o.signal, timeoutMs: INLINE_TIMEOUT_MS }, run, () =>
    server.request("turn/start", { threadId, input: [{ type: "text", text: o.text }], environments: [], sandboxPolicy: { type: "readOnly", networkAccess: false }, approvalPolicy: "on-request", approvalsReviewer: "user" }),
  );
  if (end.status === "done") return run.collector.text();
  if (end.status === "error") throw new Error(failure ?? end.error);
  throw new Error(end.status === "limit" ? "Codex did not answer in time" : o.signal.aborted ? "cancelled" : "Codex stopped the turn");
}
