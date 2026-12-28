import { appendFileSync } from "node:fs";
import { createServer } from "node:http";
// The configuration of the fake `codex` binary: MCP servers and skills. Shapes and texts are those of Codex 0.179.0, recorded with a throwaway CODEX_HOME;
// the sign-in follows the schema only: it was never run.
// FAKE_CODEX_MCP: JSON {user, project, untrusted, system: {name: entry of config.toml}, status: {name: {toolsError, authStatus, tools, plugin}}, ms: how long each list takes (a list of
// numbers: one per list, the last one for all after it), refuse: the error of each write ("{VALUES}" = the JSON of the value), overridden: the message of each write that another layer beats,
// login: {url, error, ms}, cli: [{name: entry or null}]: what another program changes right before each write}. `status` of a server without an entry: a plugin's. FAKE_CODEX_SKILLS: JSON [{name, path, scope, enabled, description, pluginId}], FAKE_CODEX_SKILL_ERRORS: JSON [{path, message}].
import { createPlugins } from "./fake-codex-plugins.mjs";

const parse = (text, fallback) => (text ? JSON.parse(text) : fallback);

/** `mcp_servers."a.b".enabled` as its parts. */
const pathOf = (keyPath) => [...keyPath.matchAll(/"((?:\\.|[^"\\])*)"|[^."]+/g)].map((m) => (m[1] === undefined ? m[0] : JSON.parse(m[0])));

export function createConfig({ env, send }) {
  const mcp = { user: {}, project: {}, untrusted: {}, system: {}, status: {}, ...parse(env.FAKE_CODEX_MCP, {}) };
  const skills = parse(env.FAKE_CODEX_SKILLS, []);
  const plugins = createPlugins({ env, send });
  const waits = [mcp.ms ?? 0].flat();
  /** As the real one: a write that names an older version is refused. */
  let version = 0;
  const change = (name, entry) => (version++, entry === null ? delete mcp.user[name] : (mcp.user[name] = entry));
  const merged = (withProject) => {
    const all = {};
    for (const layer of [mcp.system, mcp.user, ...(withProject ? [mcp.project] : [])]) for (const [name, entry] of Object.entries(layer)) all[name] = { ...all[name], ...entry };
    return Object.fromEntries(Object.entries(all).map(([name, e]) => [name, { environment_id: "local", enabled: true, tool_timeout_sec: null, ...e }]));
  };
  const layer = (name, servers, disabledReason = null, plugged = {}, at = 0) => ({ name, version: `sha256:${name.type === "user" ? version : 0}.${at}`, config: { ...(Object.keys(servers).length && { mcp_servers: servers }), ...(Object.keys(plugged).length && { plugins: plugged }) }, disabledReason });

  /** True when it was one of these requests. */
  return ({ id, method, params }) => {
    const fail = (message) => (send({ id, error: { code: -32600, message } }), true);
    const reply = (result) => (send({ id, result }), true);
    if (plugins.handle({ id, method, params })) return true;
    switch (method) {
      case "config/read": {
        if (!params?.includeLayers) return false;
        const p = plugins.config();
        return reply({
          config: { mcp_servers: merged(true), plugins: { ...p.plugins, ...p.project }, marketplaces: p.marketplaces, features: p.features },
          origins: {},
          layers: [
            layer({ type: "project", dotCodexFolder: "/work/proj/.codex" }, mcp.project, null, p.project),
            layer({ type: "project", dotCodexFolder: "/work/.codex" }, mcp.untrusted, "To load project-local config, hooks, and exec policies, add /work as a trusted project."),
            layer({ type: "user", file: "/home/alice/.codex/config.toml", profile: null }, mcp.user, null, p.plugins, p.version),
            layer({ type: "system", file: "/etc/codex/config.toml" }, mcp.system),
          ],
        });
      }
      case "mcpServerStatus/list": {
        const rows = Object.entries({ ...merged(!!params?.threadId), ...Object.fromEntries(Object.entries(mcp.status).filter(([, s]) => s.plugin).map(([name]) => [name, { enabled: true }])) });
        const data = rows.map(([name, e]) => {
          const s = e.enabled ? (mcp.status[name] ?? {}) : {};
          const failed = s.toolsError ?? null;
          return {
            name,
            environmentId: null,
            runtimeStatus: params?.threadId ? (failed ? "failed" : e.enabled ? "connected" : "disabled") : null,
            pluginId: s.plugin ?? null,
            httpOrigin: null,
            httpUrl: e.url ?? null,
            serverInfo: e.enabled && !failed ? { name: "srv", title: null, version: "1.2", description: null, icons: null, websiteUrl: null } : null,
            serverCapabilities: null,
            toolListMeta: null,
            tools: e.enabled && !failed ? (s.tools ?? {}) : {},
            toolsError: failed,
            resources: [],
            resourceTemplates: [],
            authStatus: s.authStatus ?? "unsupported",
          };
        });
        setTimeout(reply, waits.length > 1 ? waits.shift() : waits[0], { data, nextCursor: null });
        return true;
      }
      case "config/batchWrite": {
        const [{ keyPath, value }] = params.edits;
        if (mcp.refuse) return fail(mcp.refuse.replaceAll("{VALUES}", JSON.stringify(value)));
        const [, name, key] = pathOf(keyPath);
        for (const [n, entry] of Object.entries(mcp.cli?.shift() ?? {})) change(n, entry);
        if (params.expectedVersion && params.expectedVersion.split(".")[0] !== `sha256:${version}`) return fail("Configuration was modified since last read. Fetch latest version and retry.");
        if (key && !mcp.user[name]) return fail(`Invalid configuration: invalid transport\nin \`mcp_servers.${name}\`\n`);
        change(name, key ? { ...mcp.user[name], [key]: value } : value);
        return reply({ status: mcp.overridden ? "okOverridden" : "ok", version: `sha256:${version}`, filePath: "/home/alice/.codex/config.toml", overriddenMetadata: mcp.overridden ? { message: mcp.overridden, overridingLayer: {}, effectiveValue: null } : null });
      }
      case "config/mcpServer/reload":
        return reply({});
      case "mcpServer/oauth/login": {
        let { url = "https://auth.example.com/authorize?state=fake-state", error, ms = 50, listen } = mcp.login ?? {};
        const option = (key) => process.argv.find((a) => a.startsWith(`${key}=`))?.slice(key.length + 1);
        const own = option("mcp_oauth_callback_url");
        const done = () => {
          if (!error) mcp.status[params.name] = { authStatus: "oAuth" };
          send({ method: "mcpServer/oauthLogin/completed", params: { name: params.name, threadId: null, loginId: "login-1", success: !error, ...(error && { error: error.replaceAll("{URL}", url) }) } });
        };
        if (!own && !listen) {
          reply({ authorizationUrl: url, loginId: "login-1" });
          setTimeout(done, ms);
          return true;
        }
        // `login.error` is the outcome of a sign-in without a listener only.
        error = undefined;
        // A callback listener as the real one: the redirect arrives at it; `code=bad` fails the sign-in.
        const listener = createServer((req, res) => {
          env.FAKE_CODEX_LOG && appendFileSync(env.FAKE_CODEX_LOG, `${JSON.stringify({ pid: process.pid, callback: req.url })}\n`);
          res.end("ok");
          listener.close();
          if (new URL(req.url, "http://x").searchParams.get("code") === "bad") error = "invalid_grant for {URL}";
          done();
        });
        listener.listen(Number(option("mcp_oauth_callback_port") ?? 0), "127.0.0.1", () => {
          const redirect = own ? `${own}/cb1` : `http://127.0.0.1:${listener.address().port}/callback`;
          reply({ authorizationUrl: `https://auth.example.com/authorize?redirect_uri=${encodeURIComponent(redirect)}&state=s1`, loginId: "login-1" });
        });
        listener.unref();
        return true;
      }
      case "skills/list":
        return reply({ data: params.cwds.map((cwd) => ({ cwd, skills: skills.map((s) => ({ description: "", pluginId: null, enabled: true, ...s })), errors: parse(env.FAKE_CODEX_SKILL_ERRORS, []) })) });
      case "skills/config/write": {
        // As the real one: an unknown path is written without an error.
        const row = skills.find((s) => s.path === params.path);
        if (row) row.enabled = params.enabled;
        return reply({ effectiveEnabled: params.enabled });
      }
      default:
        return false;
    }
  };
}
