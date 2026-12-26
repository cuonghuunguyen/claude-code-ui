// The Plugins dialog of a Codex session (docs/spec.md "Config dialogs: plugins"). A plugin can bring MCP servers, hooks and other programs: nothing is installed or updated
// before a click. `plugin/list` is not harmless: it also copies the changed plugins of local marketplace folders into Codex (measured), so opening the dialog asks `plugin/installed`.
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, resolve } from "node:path";
import type { AvailablePlugin, ConfigCapabilities, InstalledPlugin, MarketplaceInfo, MarketplacesResult, MarketplaceWriteResult, PluginsListResult, PluginWriteResult } from "@claude-ui/protocol";
import type { Configured } from "./codex-config.ts";
import { secretsOf } from "./codex-secrets.ts";
import { CodexError, type CodexServer } from "./codex-server.ts";
import { EngineError, type EngineConfig } from "./engine-catalogue.ts";

type Json = Record<string, any>;

const OFF = "Plugins are off in Codex. Set plugins = true under [features] in its config.toml.";
const USER_ONLY = "Codex installs and removes a plugin for all your projects, not for one.";
const NO_UPDATE = "Codex updates a plugin together with its Git marketplace: update it in the Marketplaces tab.";
const FOUND = "Codex found this marketplace by itself: it is not in your configuration, so it cannot be removed here.";
export const CODEX_PLUGIN_CONFIG = {
  pluginRemoveScopes: ["user"],
  pluginListUpdates:
    "To list what can be installed, Codex reads its marketplaces again. It then also takes over changes of installed plugins whose marketplace is a folder on this computer, as long as the list is shown.",
  gaps: { pluginUpdate: NO_UPDATE, pluginRemoveScope: "It is turned on in a configuration file that claude-ui does not change, for example in .codex/config.toml of the project." },
} satisfies Partial<ConfigCapabilities>;

/** The longest a clone or a download may take; the process that does it is then killed. */
const SLOW_MS = 5 * 60_000;
const SOURCE_MAX = 2000;
const WRITTEN: PluginWriteResult = { reload: { reloaded: 0, failed: [], errorCount: 0 } };

const fail = (code: string, message: string) => new EngineError(code, message);
const isHttp = (s: string) => /^https?:\/\//i.test(s);
const isFolder = (s: string) => /^(?:[\\/]|~(?:[\\/]|$)|\.{1,2}(?:[\\/]|$)|[a-z]:[\\/])/i.test(s);
const marketplaceOf = (id: string) => id.slice(id.lastIndexOf("@") + 1);

/** An address or path for the page: without user info, query and fragment. */
export function placeOf(source: unknown): string {
  if (typeof source !== "string") return "unknown";
  if (isFolder(source)) return source;
  const u = URL.canParse(source) ? new URL(source) : undefined;
  if (u?.host) {
    u.username = u.password = u.search = u.hash = "";
    return u.href;
  }
  // `git@host:path`, `owner/repo`. Another form is not shown: its parts are not known.
  return /^(?:[\w.-]+@)?[\w.-]+(?::[\w./~-]+|\/[\w./-]+)$/.test(source) ? source : "an address that is not shown";
}

const real = (path: string) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};
const isIn = (folder: string, path: string) => {
  const rel = relative(real(folder), real(path));
  return !rel.startsWith("..") && !/^(?:[\\/]|[a-z]:)/i.test(rel);
};

export type CodexPluginsDeps = {
  server: CodexServer;
  /** A request whose error is one of the wire. */
  call<T = Json>(method: string, params: object, timeoutMs?: number): Promise<T>;
  configured(cwd: string): Promise<Configured>;
  /** Writes one key of the user configuration; not when the file changed after `check`. */
  write(cwd: string, keyPath: string, value: unknown, check: (now: Configured) => void | Promise<void>, written: () => void): Promise<void>;
  /** Plugins changed: the dialogs of every folder ask again. */
  changed(): void;
  /** A text without the values of these `secretsOf`. */
  hide(text: string, secrets: { own: string[] }): string;
  firstLine(text: string): string;
};

export function createCodexPlugins({ server, call, configured, write, changed, hide, firstLine }: CodexPluginsDeps): EngineConfig["plugins"] {
  const clean = (text: unknown) => firstLine(server.redact.text(String(text)));

  const userHome = () => server.env().HOME || homedir();
  /** Codex keeps the clone of a Git marketplace in `.tmp/marketplaces/<name>` of it. */
  const home = () => server.env().CODEX_HOME || join(userHome(), ".codex");

  type Market = { configured?: Json; /** Shown before an install. */ place: string };
  /** A marketplace of the list. One of the project can have the name of one of the user's: then it is not the configured one. */
  function marketOf(name: string, path: string | null | undefined, now: Configured): Market {
    const c = Object.hasOwn(now.marketplaces, name) ? now.marketplaces[name]! : undefined;
    const mine = !!c && !!path && isIn(c.source_type === "git" ? join(home(), ".tmp", "marketplaces", name) : String(c.source), path);
    if (mine) return { configured: c, place: [placeOf(c.source), c.ref && `(${c.ref})`].filter(Boolean).join(" ") };
    return { place: path ?? "the online catalogue of Codex" };
  }

  /** Where the files of a plugin come from. */
  function sourceOf(s: Json | undefined, path: string, market: Market): Pick<AvailablePlugin, "sourceUrl" | "source"> {
    const at = (url: unknown, ...rest: unknown[]) => {
      const place = placeOf(url);
      const more = rest.filter(Boolean).join(", ");
      return isHttp(place) ? { sourceUrl: place, ...(more && { source: more }) } : { source: [place, more].filter(Boolean).join(", ") };
    };
    if (s?.type === "git") return at(s.url, s.path, s.refName ?? s.sha);
    if (s?.type === "npm") return { source: ["npm:", s.package, s.version, s.registry && `(${placeOf(s.registry)})`].filter(Boolean).join(" ") };
    if (s?.type !== "local") return { source: "unknown" };
    // A clone in the folder of Codex says nothing: its address does.
    const root = path.replace(/[\\/](?:\.agents[\\/]plugins|\.claude-plugin)[\\/][^\\/]+$/, "");
    if (market.configured?.source_type === "git" && isIn(root, s.path)) return at(market.configured.source, relative(real(root), real(s.path)), market.configured.ref);
    return { source: String(s.path) };
  }

  function offer(p: Json, name: string, path: string, market: Market): AvailablePlugin {
    const source = sourceOf(p.source, path, market);
    const about = p.interface?.shortDescription ?? p.interface?.longDescription;
    return {
      pluginId: p.id,
      name: p.name,
      ...(about && { description: clean(about) }),
      marketplaceName: name,
      official: false,
      installCount: 0,
      ...source,
      marketplaceSource: market.place,
      handle: JSON.stringify([path, market.place, source.sourceUrl ?? "", source.source ?? ""]),
    };
  }

  /** What Codex says is installed here, by id, with the file of its marketplace. */
  async function installedNow(cwd: string) {
    const r = await call("plugin/installed", { cwds: [cwd] });
    const markets = (r?.marketplaces ?? []) as Json[];
    const byId = new Map<string, { plugin: Json; market: Json }>();
    for (const market of markets) for (const plugin of market.plugins ?? []) if (plugin.installed && !byId.has(plugin.id)) byId.set(plugin.id, { plugin, market });
    return { markets, byId, errors: (r?.marketplaceLoadErrors ?? []) as Json[] };
  }

  async function list(cwd: string, available: boolean): Promise<PluginsListResult> {
    const now = await configured(cwd);
    const marketplaces: MarketplaceInfo[] = Object.entries(now.marketplaces).map(([name, m]) => {
      const place = marketOfConfig(m);
      return { name, official: false, ...place, ...(m.source_type !== "git" && { updatable: false as const }) };
    });
    if (now.pluginsOff) return { installed: [], available: [], marketplaces, off: OFF };
    const here = await installedNow(cwd);
    // Only what is on this computer: the online catalogue needs an account and the network.
    const all = available ? await call("plugin/list", { cwds: [cwd], marketplaceKinds: ["local"] }) : undefined;
    const markets = (all?.marketplaces ?? here.markets) as Json[];
    for (const m of markets) {
      if (!m.path || marketOf(m.name, m.path, now).configured || marketplaces.some((x) => x.path === m.path)) continue;
      marketplaces.push({ name: m.name, source: "file", path: m.path, official: false, removeGap: FOUND, updatable: false });
    }
    // Codex sends them in another order each time.
    marketplaces.sort((a, b) => a.name.localeCompare(b.name));
    const installed = [...here.byId.values()].map(({ plugin: p }): InstalledPlugin => {
      const about = p.interface?.shortDescription;
      // No version: Codex names that of the source, not of the installed copy.
      return { id: p.id, scope: "user", enabled: p.enabled === true, ...(about && { description: clean(about) }), updatable: false };
    });
    // Codex lists no plugin without its marketplace, and goes on running it.
    for (const [id, entry] of Object.entries(now.plugins))
      if (!here.byId.has(id)) installed.push({ id, scope: Object.hasOwn(now.ownPlugins, id) ? "user" : "project", enabled: entry?.enabled !== false, description: "Codex finds no marketplace for it in this folder. It can still run.", updatable: false });
    installed.sort((a, b) => a.id.localeCompare(b.id));
    const known = new Set(installed.map((p) => p.id));
    const offers = new Map<string, AvailablePlugin>();
    for (const m of (all?.marketplaces ?? []) as Json[]) {
      const market = marketOf(m.name, m.path, now);
      for (const p of m.plugins ?? []) if (m.path && !known.has(p.id) && !offers.has(p.id) && p.installPolicy !== "NOT_AVAILABLE" && p.availability !== "DISABLED_BY_ADMIN") offers.set(p.id, offer(p, m.name, m.path, market));
    }
    const errors = ((all?.marketplaceLoadErrors ?? here.errors) as Json[]).map((e) => ({ path: String(e.marketplacePath), message: clean(e.message) }));
    return { installed, available: [...offers.values()].sort((a, b) => a.pluginId.localeCompare(b.pluginId)), marketplaces, ...(errors.length && { errors }) };
  }
  const marketOfConfig = (m: Json) => (m.source_type === "git" ? { source: "git", url: placeOf(m.source) } : { source: "directory", path: placeOf(m.source) });

  /** What Git or npm says is the reason, not the command that Codex names first. */
  function said(err: unknown, urls: unknown[]): unknown {
    if (!(err instanceof CodexError || err instanceof EngineError)) return err;
    const own = urls.flatMap((url) => secretsOf({ url }).own);
    const text = hide(server.redact.text(err.message), { own });
    return fail(err.code, firstLine(/^(?:fatal|error|npm error): ?.+$/im.exec(text)?.[0] ?? text));
  }
  let busy = false;
  /** A request that waits for the network: not in the process of the sessions. */
  async function slow<T = Json>(method: string, params: object, urls: unknown[]): Promise<T> {
    if (busy) throw fail("config_busy", "Codex still works on another plugin or marketplace. Try again when that is done.");
    busy = true;
    try {
      return await server.alone<T>(method, params, SLOW_MS);
    } catch (err) {
      throw said(err, urls);
    } finally {
      busy = false;
    }
  }
  /** Runs a change, then tells the open sessions of Codex and the dialogs, also when only a part of it was done. */
  async function change<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } finally {
      await call("config/batchWrite", { edits: [], reloadUserConfig: true }).catch(() => {});
      changed();
    }
  }

  async function install(cwd: string, id: string, scope: unknown, handle: unknown): Promise<PluginWriteResult> {
    if (scope !== "user") throw fail("config_unsupported", USER_ONLY);
    const cut = id.lastIndexOf("@");
    let path: unknown;
    try {
      path = JSON.parse(String(handle))[0];
    } catch {
      // As one without a path.
    }
    if (cut < 1 || typeof path !== "string") throw fail("bad_request", "Choose a plugin of the list.");
    const now = await configured(cwd);
    if (now.pluginsOff) throw fail("config_unsupported", OFF);
    const target = { marketplacePath: path, pluginName: id.slice(0, cut) };
    const p = (await call("plugin/read", target))?.plugin?.summary as Json | undefined;
    if (p?.id !== id) throw fail("not_found", `Codex has no plugin ${id}.`);
    // The user agreed to the source on the page.
    if (offer(p, marketplaceOf(id), path, marketOf(marketplaceOf(id), path, now)).handle !== handle) throw fail("config_changed", `The source of ${id} changed since you saw it. Look at it again before you install it.`);
    const r = await change(() => (p.source?.type === "local" ? call("plugin/install", target, SLOW_MS) : slow("plugin/install", target, [p.source?.url, p.source?.registry])));
    return { ...WRITTEN, ...(r?.appsNeedingAuth?.length && { notice: "Installed. Some apps of this plugin need a sign-in in Codex." }) };
  }

  async function uninstall(cwd: string, id: string, scope: unknown): Promise<PluginWriteResult> {
    if (scope !== undefined && scope !== "user") throw fail("config_unsupported", USER_ONLY);
    const now = await configured(cwd);
    // Codex answers an unknown one without an error.
    if (!Object.hasOwn(now.ownPlugins, id) && !(await installedNow(cwd)).byId.has(id)) throw fail("not_found", `Codex has no installed plugin ${id}.`);
    await change(() => call("plugin/uninstall", { pluginId: id }));
    return WRITTEN;
  }

  async function setEnabled(cwd: string, id: string, enabled: boolean): Promise<PluginWriteResult> {
    await write(
      cwd,
      `plugins.${JSON.stringify(id)}.enabled`,
      enabled,
      async (now) => {
        if (Object.hasOwn(now.ownPlugins, id)) return;
        // Codex would store an unknown one.
        if (!(await installedNow(cwd)).byId.has(id)) throw Object.hasOwn(now.plugins, id) ? fail("config_unsupported", CODEX_PLUGIN_CONFIG.gaps.pluginRemoveScope) : fail("not_found", `Codex has no installed plugin ${id}.`);
      },
      changed,
    );
    // Codex does not say that a file of the project has priority.
    const now = await configured(cwd);
    if (now.ownPlugins[id]?.enabled === enabled && now.plugins[id]?.enabled !== enabled) throw fail("config_overridden", "Saved, but a configuration file of this project has priority here.");
    return WRITTEN;
  }

  async function addMarketplace(cwd: string, typed: unknown): Promise<MarketplaceWriteResult> {
    const s = typeof typed === "string" ? typed.trim() : "";
    if (!s || s.length > SOURCE_MAX || /[\p{Cc}]/u.test(s)) throw fail("bad_request", "Enter a GitHub repository, a Git address or a folder.");
    // The folder of a relative path is the project, not that of the process.
    const source = !isFolder(s) ? s : /^~/.test(s) ? join(userHome(), s.slice(1)) : resolve(cwd, s);
    const drop = secretsOf({ url: source }).everywhere.map((v) => server.redact.add(v));
    try {
      const r = await change(() => (isFolder(s) ? call("marketplace/add", { source }, SLOW_MS).catch((err) => Promise.reject(said(err, []))) : slow("marketplace/add", { source }, [source])));
      return r?.alreadyAdded ? { notice: `${r.marketplaceName} was added before.` } : {};
    } finally {
      for (const d of drop) d();
    }
  }

  const entryOf = (now: Configured, name: unknown): Json => {
    if (typeof name !== "string" || !Object.hasOwn(now.marketplaces, name)) throw fail("not_found", "Your configuration of Codex has no such marketplace.");
    return now.marketplaces[name]!;
  };

  async function removeMarketplace(cwd: string, name: string): Promise<PluginWriteResult> {
    const now = await configured(cwd);
    entryOf(now, name);
    const { byId } = now.pluginsOff ? { byId: new Map<string, { market: Json }>() } : await installedNow(cwd);
    // Codex keeps running a plugin whose marketplace is gone, and no longer lists it: the plugins go first. Not those of another marketplace of this name.
    const own = Object.keys(now.ownPlugins).filter((id) => marketplaceOf(id) === name && (!byId.has(id) || marketOf(name, byId.get(id)!.market.path, now).configured));
    await change(async () => {
      for (const pluginId of own) await call("plugin/uninstall", { pluginId });
      await call("marketplace/remove", { marketplaceName: name });
    });
    return WRITTEN;
  }

  async function updateMarketplace(cwd: string, name: string): Promise<MarketplaceWriteResult> {
    const entry = entryOf(await configured(cwd), name);
    if (entry.source_type !== "git") throw fail("config_unsupported", `${name} is a folder on this computer: Codex reads it directly.`);
    const errorOf = (r: Json) => r?.errors?.[0]?.message;
    const r = await change(async () => {
      const run = () => slow("marketplace/upgrade", { marketplaceName: name }, [entry.source]);
      const first = await run();
      // Each start of Codex updates the Git marketplaces too, maybe right now.
      return /auto-upgrade was in flight/.test(String(errorOf(first))) ? run() : first;
    });
    const error = errorOf(r);
    if (error) throw said(fail("codex_failed", String(error)), [entry.source]);
    return { notice: r?.upgradedRoots?.length ? `${name} and its installed plugins were updated.` : `${name} is up to date.` };
  }

  return async (msg, cwd): Promise<PluginsListResult | PluginWriteResult | MarketplacesResult | MarketplaceWriteResult> => {
    if ("pluginId" in msg && typeof msg.pluginId !== "string") throw fail("bad_request", "No plugin was named.");
    switch (msg.type) {
      case "plugins.list":
        return list(cwd, msg.available === true);
      case "marketplace.list":
        return { marketplaces: (await list(cwd, false)).marketplaces };
      case "plugins.install":
        return install(cwd, msg.pluginId, msg.scope, msg.handle);
      case "plugins.uninstall":
        return uninstall(cwd, msg.pluginId, msg.scope);
      case "plugins.setEnabled":
        return setEnabled(cwd, msg.pluginId, msg.enabled === true);
      case "marketplace.add":
        return addMarketplace(cwd, msg.source);
      case "marketplace.remove":
        return removeMarketplace(cwd, msg.name);
      case "marketplace.update":
        return updateMarketplace(cwd, msg.name);
      default:
        throw fail("config_unsupported", NO_UPDATE);
    }
  };
}
