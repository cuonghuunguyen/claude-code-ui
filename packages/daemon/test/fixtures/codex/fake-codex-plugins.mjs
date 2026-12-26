// The plugins and marketplaces of the fake `codex` binary. Shapes and texts are those of Codex 0.179.0, recorded with a throwaway CODEX_HOME and local folders.
// FAKE_CODEX_PLUGINS=<file>: JSON, read again for each request and written back, because a request can come to a second process:
// {configured: {name: {source_type, source, ref}}, plugins: {id: {enabled}} (the user file), project: {id: {enabled}} (the file of the project), off: true (`features.plugins = false`),
// disk: [{name, path, own: true (found without the configuration), plugins: [{name, source, about, policy, availability}]}], errors: [{marketplacePath, message}], installed: [id],
// addable: {source: name}, refuse: {method: error}, apps: true (an install names an app), upgrade: {name: error or "same"} (upgradeOnce: true: only the next one), cli: [state changes right before a write], copied: how often
// `plugin/list` took over the changed plugins of local folders}. A source with "slow" is never answered: a child process runs like the Git of the real one ({child: pid} in the log), and the server does not end before it.
import { spawn } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";

export function createPlugins({ env, send }) {
  const file = env.FAKE_CODEX_PLUGINS;
  const read = () => ({ configured: {}, plugins: {}, project: {}, disk: [], installed: [], addable: {}, refuse: {}, upgrade: {}, copied: 0, version: 0, ...(file && JSON.parse(readFileSync(file, "utf8"))) });
  const save = (s) => file && writeFileSync(file, JSON.stringify(s));
  const written = (s) => save({ ...s, version: s.version + 1 });

  const hang = () => {
    const { pid } = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
    process.stdin.removeAllListeners("end");
    if (env.FAKE_CODEX_LOG) appendFileSync(env.FAKE_CODEX_LOG, `${JSON.stringify({ child: pid })}\n`);
    return true;
  };
  const summary = (s, m, p) => {
    const id = `${p.name}@${m.name}`;
    const installed = s.installed.includes(id);
    return {
      id, name: p.name, remotePluginId: null, version: null, localVersion: p.source?.path ? "1.0.0" : null, shareContext: null, source: { type: "local", path: `${m.root ?? ""}/plugins/${p.name}`, ...p.source }, installed, installedAt: null,
      enabled: installed && ({ ...s.plugins[id], ...s.project[id] }.enabled ?? true), installPolicy: p.policy ?? "AVAILABLE", installPolicySource: null, mustShowInstallationInterstitial: null, authPolicy: "ON_INSTALL",
      availability: p.availability ?? "AVAILABLE", disabledReason: null, eligiblePlanTypes: null, interface: p.about ? { displayName: null, shortDescription: p.about, longDescription: null } : null, keywords: [],
    };
  };
  const shown = (s) => (s.off ? [] : s.disk.filter((m) => m.own || s.configured[m.name]));

  return {
    config: () => (({ configured, plugins, project, off, version }) => ({ version, marketplaces: configured, plugins, project, features: off ? { plugins: false } : {} }))(read()),
    /** True when it was one of these requests. */
    handle({ id, method, params }) {
      const fail = (message) => (send({ id, error: { code: -32600, message } }), true);
      const reply = (result) => (send({ id, result }), true);
      const s = read();
      if (s.refuse[method] && (method !== "config/batchWrite" || params.edits.length)) return fail(s.refuse[method]);
      const entry = (m, plugins) => ({ name: m.name, path: m.path, interface: null, plugins });
      const errors = s.errors ?? [];
      switch (method) {
        case "plugin/installed":
          return reply({ marketplaces: shown(s).map((m) => entry(m, m.plugins.map((p) => summary(s, m, p)).filter((p) => p.installed))).filter((m) => m.plugins.length), marketplaceLoadErrors: errors });
        case "plugin/list":
          save({ ...s, copied: s.copied + 1 });
          return reply({ marketplaces: shown(s).map((m) => entry(m, m.plugins.map((p) => summary(s, m, p)))), marketplaceLoadErrors: errors, featuredPluginIds: [] });
        case "plugin/read":
        case "plugin/install": {
          const m = s.disk.find((x) => x.path === params.marketplacePath);
          const p = m?.plugins.find((x) => x.name === params.pluginName);
          if (!p) return fail(`plugin \`${params.pluginName}\` was not found in marketplace \`${m?.name}\``);
          const row = summary(s, m, p);
          if (method === "plugin/read") return reply({ plugin: { marketplaceName: m.name, marketplacePath: m.path, summary: row, description: null, skills: [], hooks: [], apps: [], mcpServers: [] } });
          if (/slow/.test(JSON.stringify(row.source))) return hang();
          written({ ...s, installed: [...s.installed, row.id], plugins: { ...s.plugins, [row.id]: { enabled: true } } });
          return reply({ authPolicy: "ON_INSTALL", appsNeedingAuth: s.apps ? [{ id: "mail", name: "Mail" }] : [] });
        }
        case "plugin/uninstall": {
          // As the real one: an unknown one is no error.
          const { [params.pluginId]: _, ...plugins } = s.plugins;
          written({ ...s, plugins, installed: s.installed.filter((x) => x !== params.pluginId) });
          return reply({});
        }
        case "marketplace/add": {
          if (/slow/.test(params.source)) return hang();
          const name = s.addable[params.source];
          if (!name) return fail("invalid marketplace source format; expected owner/repo, a git URL, or a local marketplace path");
          const alreadyAdded = !!s.configured[name];
          written({ ...s, configured: { ...s.configured, [name]: { source_type: params.source.startsWith("/") ? "local" : "git", source: params.source } } });
          return reply({ marketplaceName: name, installedRoot: "/x", alreadyAdded });
        }
        case "marketplace/remove": {
          const { [params.marketplaceName]: gone, ...configured } = s.configured;
          if (!gone) return fail(`marketplace \`${params.marketplaceName}\` is not configured or installed`);
          written({ ...s, configured });
          return reply({ marketplaceName: params.marketplaceName, installedRoot: null });
        }
        case "marketplace/upgrade": {
          const how = s.upgrade[params.marketplaceName];
          if (s.upgradeOnce) save({ ...s, upgrade: {}, upgradeOnce: false });
          const errors = how && how !== "same" ? [{ marketplaceName: params.marketplaceName, message: how }] : [];
          return reply({ selectedMarketplaces: [params.marketplaceName], upgradedRoots: how ? [] : ["/x"], errors });
        }
        case "config/batchWrite": {
          const [edit] = params.edits;
          if (edit && !edit.keyPath.startsWith("plugins.")) return false;
          const done = { status: "ok", version: "sha256:x", filePath: "/home/alice/.codex/config.toml", overriddenMetadata: null };
          if (!edit) return reply(done);
          const [cli, ...rest] = s.cli ?? [];
          const now = cli ? { ...s, ...cli, cli: rest, version: s.version + 1 } : s;
          save(now);
          if (params.expectedVersion && Number(params.expectedVersion.split(".")[1]) !== now.version) return fail("Configuration was modified since last read. Fetch latest version and retry.");
          const [, id] = /^plugins\.("(?:\\.|[^"\\])*")\.enabled$/.exec(edit.keyPath);
          written({ ...now, plugins: { ...now.plugins, [JSON.parse(id)]: { enabled: edit.value } } });
          return reply(done);
        }
        default:
          return false;
      }
    },
  };
}
