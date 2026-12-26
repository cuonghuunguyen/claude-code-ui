// @module-tag contract
// No credential of a Codex login or of an MCP server leaves the daemon but in the one reply that needs it (docs/spec.md "Codex engine", "Login"; "Config dialogs"). Every value here is made up.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { createCodexRedact, hideForms, TEXT_MAX } from "../src/codex-redact.ts";
import { acquireLogBuffer } from "../src/log-buffer.ts";
import { boot, OTHER_HOST, script, until } from "./codex-boot.ts";

const KEY = "sk-test-canary-0123456789abcdef";
const URL_STATE = "canary-state-5b1f7c";
const CODE = "QXZW-7431";
const ACCESS = "eyJjYW5hcnkxMjM0.eyJjYW5hcnk1Njc4.canarySignature99";
const REFRESH = "canaryOpaqueRefresh42";
const QUERY = "canaryQuery77";
/** Of MCP servers: in the configuration, and in one that is added. `PIN`: short. */
const MCP = { HEADER: "canaryHeader31", ENV: "canaryEnv32", MCP_QUERY: "canaryMcpQuery33", ARG: "canaryArg34", USER: "canaryUser35", PIN: "q7x2", ADD_HEADER: "canaryAddHeader36", ADD_ENV: "canaryAddEnv37", ADD_QUERY: "canaryAddQuery38", ADD_ARG: "canaryAddArg39", ADD_PIN: "w8z3", MCP_STATE: "canaryMcpState40" };
const SECRETS = { KEY, URL_STATE, CODE, ACCESS, REFRESH, QUERY, ...MCP };

const filesOf = (dir: string): string[] => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));

it("no credential reaches a file, a log, a status, a transcript or another page", { timeout: 60_000 }, async () => {
  const printed: string[] = [];
  const spies = (["log", "warn", "error", "info", "debug"] as const).map((level) => vi.spyOn(console, level).mockImplementation((...a) => void printed.push(a.map(String).join(" "))));
  // What the Assistant's logs_read returns.
  const buffer = acquireLogBuffer();
  const mcp = {
    user: {
      web: { url: `https://${MCP.USER}@mcp.example.com/mcp?key=${MCP.MCP_QUERY}`, http_headers: { Authorization: `Bearer ${MCP.HEADER}` } },
      tool: { command: "node", args: ["srv.mjs", "--token", MCP.ARG, MCP.PIN], env: { API_KEY: MCP.ENV } },
      login: { url: `https://mcp.example.com/login?${MCP.MCP_QUERY}` },
    },
    status: { web: { toolsError: `web of ${MCP.USER}: ${MCP.HEADER} ${MCP.MCP_QUERY} refused` }, tool: { toolsError: `tool: ${MCP.ARG} ${MCP.PIN} ${MCP.ENV} failed` }, login: { authStatus: "notLoggedIn", toolsError: "Auth required" } },
    refuse: "Invalid configuration: {VALUES}",
    login: { url: `https://auth.example.com/authorize?state=${MCP.MCP_STATE}`, error: `callback {URL} with ${MCP.MCP_STATE}` },
  };
  const failed = { message: `mcp: ${MCP.HEADER} ${MCP.ENV} ${MCP.MCP_QUERY} stream error: https://api.example.com/v1/responses?api=${QUERY}#${QUERY} {"refresh_token":"${REFRESH}"}`, codexErrorInfo: "other" };
  // As the real one says it when the connection drops in a call.
  const callError = `error sending request for url (https://mcp.example.com/mcp?key=${MCP.MCP_QUERY}) with ${MCP.HEADER}`;
  const call = (id: string, threadId?: string) => ({ notify: true as const, method: "item/completed", params: { ...(threadId && { threadId }), item: { type: "mcpToolCall", id, server: "web", tool: "look", status: "failed", arguments: {}, result: null, error: { message: callError }, durationMs: 1 } } });
  const spawnError = { notify: true as const, method: "item/completed", params: { item: { type: "collabAgentToolCall", id: "lost", tool: "spawnAgent", status: "failed", senderThreadId: null, receiverThreadIds: [], agentsStates: { x: { status: "errored", message: callError } } } } };
  const child = "00000000-0000-7000-8000-0000000000c1";
  const agent = [
    { notify: true as const, method: "item/completed", params: { item: { type: "subAgentActivity", id: "spawn", kind: "started", agentThreadId: child, agentPath: "/root/reader", startedAtMs: 1 } } },
    { notify: true as const, method: "turn/started", params: { threadId: child, turn: { id: "ct" } } },
    call("childCall", child),
    { notify: true as const, method: "turn/completed", params: { threadId: child, turn: { id: "ct", status: "failed", items: [], error: failed } } },
  ];
  const turn = script([...agent, call("ownCall"), spawnError, { notify: true, method: "warning", params: { message: `config: Authorization: Bearer ${ACCESS}` } }], { failed });
  const env = {
    FAKE_CODEX_SCRIPT: turn,
    FAKE_CODEX_STATE: URL_STATE,
    FAKE_CODEX_CODE: CODE,
    FAKE_CODEX_LOGINS: JSON.stringify([{}, { error: "Incorrect API key provided: {KEY}." }, { error: `callback {URL} failed, got ${URL_STATE}` }, { error: "Code {CODE} expired" }, { hold: true }]),
    FAKE_CODEX_MCP: JSON.stringify(mcp),
    FAKE_CODEX_EXIT_ON: "model/list",
    FAKE_CODEX_STDERR: `ERROR auth: {"access_token":"${ACCESS}","refresh_token":"${REFRESH}"}\nretry with ${KEY} at https://auth.example.com/cb?state=${URL_STATE}\n\x1b[3mrefresh_token\x1b[0m\x1b[2m=\x1b[0m${REFRESH}\nAuthorization: Bearer ${ACCESS}\nmcp ${MCP.HEADER} ${MCP.ENV} ${MCP.ADD_ENV} ${MCP.MCP_STATE}`,
  };
  const d = await boot({ env });
  const phone = await d.connect(OTHER_HOST);
  const over = (id: string) => until(() => (d.inbox as any[]).some((m) => m.type === "codex.account" && m.login?.id === id && m.login.ok !== undefined));
  const login = async (method: "browser" | "device") => (await d.request({ type: "codex.login", method })).result as { loginId: string; url: string; code?: string };
  try {
    expect((await d.request({ type: "codex.login", method: "apiKey", key: KEY })).result, "key accepted").toEqual({ account: { state: "apiKey" } });
    expect(await d.request({ type: "codex.login", method: "apiKey", key: KEY }), "key refused").toMatchObject({ type: "error", message: "Codex refused the request: Incorrect API key provided: [redacted]." });
    const browser = await login("browser");
    expect.soft(browser.url, "the asking page gets the address").toContain(URL_STATE);
    await over(browser.loginId);
    const device = await login("device");
    expect.soft(device.code, "the asking page gets the code").toBe(CODE);
    await over(device.loginId);

    const at = { cwd: d.project, engine: "codex" };
    const listed = (await d.request({ type: "mcp.list", ...at })).result.servers as any[];
    expect.soft(listed.map((s) => [s.error, s.config.url]), "MCP servers").toEqual([
      ["web of [redacted]: [redacted] [redacted] refused", "https://***@mcp.example.com/mcp?key=***"],
      ["tool: [redacted] [redacted] [redacted] failed", undefined],
      [undefined, "https://mcp.example.com/login?***"],
    ]);
    const add = (name: string, config: object) => d.request({ type: "mcp.add", ...at, name, scope: "user", config });
    expect.soft(await add("a", { transport: "stdio", command: "node", args: [`--key=${MCP.ADD_ARG}`, MCP.ADD_PIN], env: [`A=${MCP.ADD_ENV}`] }), "refused stdio server").toMatchObject({ type: "error", message: expect.stringMatching(/^Codex refused the request: Invalid configuration: \{"command":"node"/) });
    expect.soft(await add("b", { transport: "http", url: `https://mcp.example.com/?key=${MCP.ADD_QUERY}`, headers: [`X-Org: ${MCP.ADD_HEADER}`] }), "refused http server").toMatchObject({ type: "error" });
    const page = await d.request({ type: "mcp.authenticate", ...at, name: "login" });
    expect.soft(page.result.authUrl, "the asking page gets the MCP address").toContain(MCP.MCP_STATE);
    await until(() => (d.inbox as any[]).some((m) => m.type === "config.changed"));
    expect.soft((await d.request({ type: "mcp.list", ...at })).result.servers[2].error, "failed MCP sign-in").toBe("The sign-in failed: callback [redacted] with [redacted]");

    const id = await d.session();
    await d.prompt(id);
    await d.idle(id);
    const notices = d.parts(id).filter((p) => p.type === "notice").map((p) => p.text);
    expect.soft(notices, "the texts stay readable").toEqual(["config: Authorization: [redacted]", expect.stringContaining("mcp: [redacted] [redacted] [redacted] stream error: https://api.example.com/v1/responses?[redacted]")]);

    expect.soft(d.parts(id).find((p) => p.type === "tool_result" && p.toolUseId === "spawn"), "the error of a subagent").toMatchObject({ toolUseId: "spawn", output: expect.stringContaining("mcp: [redacted] [redacted] [redacted] stream error: https://api.example.com/v1/responses?[redacted]") });

    const said = "error sending request for url (https://mcp.example.com/mcp?[redacted] with [redacted]";
    const failures = (parts: ReturnType<typeof d.parts>) => parts.filter((p) => p.type === "tool_result" && ["ownCall", "childCall"].includes(p.toolUseId)).map((p) => (p as { output: string }).output);
    expect.soft(failures(d.parts(id)), "failed tool calls").toEqual([said, said]);

    const waiting = await login("device");
    expect.soft(await d.request({ type: "models.list", engine: "codex", cwd: d.project }), "crash").toMatchObject({ type: "error" });
    await over(waiting.loginId);
    expect.soft((await d.request({ type: "codex.status" })).result, "status after the crash").toMatchObject({ state: "failed", message: expect.stringContaining("Codex stopped: ERROR auth:") });
    (d.env as Record<string, string>).FAKE_CODEX_VERSION_ERROR = `bad config: refresh_token = "${REFRESH}" ${ACCESS}`;
    expect.soft((await d.request({ type: "codex.status" })).result, "status of a broken binary").toMatchObject({ state: "failed" });
    (d.env as Record<string, string>).FAKE_CODEX_VERSION_ERROR = "";
    (d.env as Record<string, string>).FAKE_CODEX_VERSION = `none, access_token: ${ACCESS}`;
    expect.soft((await d.request({ type: "codex.status" })).result, "status without a version").toMatchObject({ state: "failed" });
    delete (d.env as Record<string, string>).FAKE_CODEX_VERSION;
    await d.request({ type: "settings.get" });
    d.close();
    const again = await boot({ root: d.root, env: { FAKE_CODEX_VERSION_ERROR: "", FAKE_CODEX_MCP: JSON.stringify(mcp) } });
    await again.request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 });
    expect.soft(failures(again.parts(id)), "failed tool calls after a restart").toEqual([said, said]);
    const fork = (await again.request({ type: "session.fork", sessionId: id })).result.session.id as string;
    await again.request({ type: "session.subscribe", sessionId: fork, sinceSeq: 0 });
    expect.soft(failures(again.parts(fork)), "failed tool calls in a fork").toEqual([said, said]);

    const own = new Set([browser.loginId, device.loginId, waiting.loginId]);
    const places: Record<string, string> = {
      console: printed.join("\n"),
      logs_read: buffer.lines().join("\n"),
      "another page": JSON.stringify(phone.got),
      "the asking page": JSON.stringify((d.inbox as any[]).filter((m) => !(m.type === "reply" && (own.has(m.result?.loginId) || m.result?.authUrl)))),
      "after a restart": JSON.stringify(again.inbox),
    };
    // The files of the fake itself hold everything: the values did arrive.
    const ofFake = [join(d.root, "fake.log"), join(d.root, "threads.json")];
    for (const file of filesOf(d.root)) if (!ofFake.includes(file)) places[file.slice(d.root.length)] = readFileSync(file, "latin1");
    expect(readFileSync(ofFake[0]!, "utf8")).toContain(KEY);
    for (const [name, value] of Object.entries(MCP)) if (name.startsWith("ADD_")) expect(readFileSync(ofFake[0]!, "utf8"), name).toContain(value);
    expect(Object.keys(places).some((p) => p.endsWith("sessions.json"))).toBe(true);
    for (const [place, text] of Object.entries(places)) for (const [name, value] of Object.entries(SECRETS)) expect.soft(text.includes(value), `${name} in ${place}`).toBe(false);
  } finally {
    buffer.release();
    for (const s of spies) s.mockRestore();
  }
});

it.each([
  ["a JSON pair inside a JSON string", String.raw`body: "{\"refresh_token\":\"${REFRESH}\",\"n\":1}"`],
  ["a JSON pair that was cut", `{"id_token": "${REFRESH}`],
  ["a header with several values", `Cookie: a=${REFRESH}; b=${REFRESH}`],
  ["a header without a scheme", `authorization: ${REFRESH}`],
  ["user info of an address", `https://alice:${REFRESH}@api.example.com/v1`],
  ["a code in JSON", `{"user_code":"${REFRESH}","device_auth_id": "${REFRESH}"}`],
  ["a code by its name", `user_code: ${REFRESH}, device_code=${REFRESH} device_auth_id: Some("${REFRESH}")`],
  ["a value of the wrong type in config.toml", `invalid type: string "X-Key: ${REFRESH} \\"${REFRESH}\\"", expected a map\nin \`mcp_servers.z.http_headers\``],
  ["a key that was shortened", "Incorrect API key provided: sk-proj-canary***wxyz"],
])("the redaction finds %s", (_name, text) => {
  expect(createCodexRedact().text(text)).not.toMatch(/canary/i);
});

it.each(["a://", "a://?", "a://b:c", "a://b@", "a+", "token-", "token:", "token=x ", '"token":', '"token":"', '\\"token\\":\\"', "\\", "cookie: ", "authorization", "user_code:", "device-code: Some(", "sk-", 'invalid type: string "', 'invalid type: string "\\', "Bearer ", "-----BEGIN PRIVATE KEY-----", "eyJaaaaaaaaaa", "eyJaaaaaaaaaa.", "ghp_", "\x1b]", "\x1b[0", "a\b", "a", "-", "@", " "])(
  "300 KB of %j do not block the daemon",
  (part) => {
    const text = part.repeat(300_000 / part.length);
    const redact = createCodexRedact();
    redact.add(CODE);
    for (const run of [hideForms, redact.text]) {
      const t = performance.now();
      run(text);
      expect(performance.now() - t).toBeLessThan(1000);
    }
  },
);

it("a very long text is cut, and no half of a credential stays at the cut", () => {
  const redact = createCodexRedact();
  redact.add(REFRESH);
  const usual = "a line of an error\n".repeat(500);
  expect(redact.text(usual)).toBe(usual);
  for (let n = 0; n <= REFRESH.length; n++) {
    const out = redact.text(`${"x ".repeat(TEXT_MAX / 2)}${REFRESH.slice(n)} ${REFRESH} `.repeat(3));
    expect(out.length).toBeLessThanOrEqual(TEXT_MAX + 2);
    expect(out.endsWith("…")).toBe(true);
    expect(redact.text(`${"x".repeat(TEXT_MAX - n)}${REFRESH}${" y".repeat(TEXT_MAX)}`)).not.toContain("canary");
  }
});

it("a known value is hidden in each form until it is forgotten; other text stays", () => {
  const redact = createCodexRedact();
  const forget = redact.add(CODE);
  redact.add(`https://auth.example.com/a?state=${URL_STATE}%2F1`);
  expect(redact.text(`codes ${CODE}, qxzw7431; state ${URL_STATE}/1; exit code 1 in /work/proj`)).toBe("codes [redacted], [redacted]; state [redacted]; exit code 1 in /work/proj");
  forget();
  expect(redact.text(CODE)).toBe(CODE);
});
