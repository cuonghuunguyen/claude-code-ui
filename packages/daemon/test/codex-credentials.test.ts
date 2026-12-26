// @module-tag contract
// No credential of a Codex login leaves the daemon but in the one reply that needs it (docs/spec.md "Codex engine", "Login"). Every value here is made up.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { createCodexRedact } from "../src/codex-redact.ts";
import { acquireLogBuffer } from "../src/log-buffer.ts";
import { boot, OTHER_HOST, script, until } from "./codex-boot.ts";

const KEY = "sk-test-canary-0123456789abcdef";
const URL_STATE = "canary-state-5b1f7c";
const CODE = "QXZW-7431";
const ACCESS = "eyJjYW5hcnkxMjM0.eyJjYW5hcnk1Njc4.canarySignature99";
const REFRESH = "canaryOpaqueRefresh42";
const QUERY = "canaryQuery77";
const SECRETS = { KEY, URL_STATE, CODE, ACCESS, REFRESH, QUERY };

const filesOf = (dir: string): string[] => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));

it("no credential reaches a file, a log, a status, a transcript or another page", { timeout: 60_000 }, async () => {
  const printed: string[] = [];
  const spies = (["log", "warn", "error", "info", "debug"] as const).map((level) => vi.spyOn(console, level).mockImplementation((...a) => void printed.push(a.map(String).join(" "))));
  // What the Assistant's logs_read returns.
  const buffer = acquireLogBuffer();
  const failed = { message: `stream error: https://api.example.com/v1/responses?api=${QUERY}#${QUERY} {"refresh_token":"${REFRESH}"}`, codexErrorInfo: "other" };
  const child = "00000000-0000-7000-8000-0000000000c1";
  const agent = [
    { notify: true as const, method: "item/completed", params: { item: { type: "subAgentActivity", id: "spawn", kind: "started", agentThreadId: child, agentPath: "/root/reader", startedAtMs: 1 } } },
    { notify: true as const, method: "turn/started", params: { threadId: child, turn: { id: "ct" } } },
    { notify: true as const, method: "turn/completed", params: { threadId: child, turn: { id: "ct", status: "failed", items: [], error: failed } } },
  ];
  const turn = script([...agent, { notify: true, method: "warning", params: { message: `config: Authorization: Bearer ${ACCESS}` } }], { failed });
  const env = {
    FAKE_CODEX_SCRIPT: turn,
    FAKE_CODEX_STATE: URL_STATE,
    FAKE_CODEX_CODE: CODE,
    FAKE_CODEX_LOGINS: JSON.stringify([{}, { error: "Incorrect API key provided: {KEY}." }, { error: `callback {URL} failed, got ${URL_STATE}` }, { error: "Code {CODE} expired" }, { hold: true }]),
    FAKE_CODEX_EXIT_ON: "model/list",
    FAKE_CODEX_STDERR: `ERROR auth: {"access_token":"${ACCESS}","refresh_token":"${REFRESH}"}\nretry with ${KEY} at https://auth.example.com/cb?state=${URL_STATE}\n\x1b[3mrefresh_token\x1b[0m\x1b[2m=\x1b[0m${REFRESH}\nAuthorization: Bearer ${ACCESS}`,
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

    const id = await d.session();
    await d.prompt(id);
    await d.idle(id);
    const notices = d.parts(id).filter((p) => p.type === "notice").map((p) => p.text);
    expect.soft(notices, "the texts stay readable").toEqual(["config: Authorization: [redacted]", expect.stringContaining("stream error: https://api.example.com/v1/responses?[redacted]")]);

    expect.soft(d.parts(id).find((p) => p.type === "tool_result"), "the error of a subagent").toMatchObject({ toolUseId: "spawn", output: expect.stringContaining("stream error: https://api.example.com/v1/responses?[redacted]") });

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
    const again = await boot({ root: d.root, env: { FAKE_CODEX_VERSION_ERROR: "" } });
    await again.request({ type: "session.subscribe", sessionId: id, sinceSeq: 0 });

    const own = new Set([browser.loginId, device.loginId, waiting.loginId]);
    const places: Record<string, string> = {
      console: printed.join("\n"),
      logs_read: buffer.lines().join("\n"),
      "another page": JSON.stringify(phone.got),
      "the asking page": JSON.stringify((d.inbox as any[]).filter((m) => !(m.type === "reply" && own.has(m.result?.loginId)))),
      "after a restart": JSON.stringify(again.inbox),
    };
    // The files of the fake itself hold everything: the values did arrive.
    const ofFake = [join(d.root, "fake.log"), join(d.root, "threads.json")];
    for (const file of filesOf(d.root)) if (!ofFake.includes(file)) places[file.slice(d.root.length)] = readFileSync(file, "latin1");
    expect(readFileSync(ofFake[0]!, "utf8")).toContain(KEY);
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
  ["a key that was shortened", "Incorrect API key provided: sk-proj-canary***wxyz"],
])("the redaction finds %s", (_name, text) => {
  expect(createCodexRedact().text(text)).not.toMatch(/canary/i);
});

it("a known value is hidden in each form until it is forgotten; other text stays", () => {
  const redact = createCodexRedact();
  const forget = redact.add(CODE);
  redact.add(`https://auth.example.com/a?state=${URL_STATE}%2F1`);
  expect(redact.text(`codes ${CODE}, qxzw7431; state ${URL_STATE}/1; exit code 1 in /work/proj`)).toBe("codes [redacted], [redacted]; state [redacted]; exit code 1 in /work/proj");
  forget();
  expect(redact.text(CODE)).toBe(CODE);
});
