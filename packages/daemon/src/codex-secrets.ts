// Which values of an MCP server's configuration are credentials (docs/spec.md "Config dialogs", Codex): the one rule, by the name of a value, its place and its form.

type Json = Record<string, any>;

/** Where a value stands. `query` also: the user name of an address. */
export type Place = "env" | "arg" | "header" | "query";
/** `everywhere`: hidden in every text of Codex. `own`: only in a text about its server, because it can be an ordinary word of others. */
export type Reach = "everywhere" | "own" | "none";

/** Shorter ones are hidden only as whole words, in a text about their server. */
export const LONG = 8;
/** A longer value is hidden as a whole only: what stands in it is not looked for, so no text is searched for thousands of values. */
export const VALUE_MAX = 8192;
/** Whole parts of a name: `AUTHOR`, `KEYCLOAK` and `MONKEY` are none. */
const NAME_PARTS = new Set("key keys auth authorization authentication token cookie cookies pass dbpass passcode pwd pat dsn jwt bearer credential credentials creds sig signature pin otp".split(" "));
/** These say it inside of a part too: `PGPASSWORD`, `authtoken`. */
const NAME_INSIDE = /passw|passphrase|secret|(?:token|cookie)$|(?:api|access|private|auth)key$/;
const namesCredential = (name: string) =>
  name.replace(/([a-z\d])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z\d]+/).some((p) => NAME_PARTS.has(p) || NAME_INSIDE.test(p));

const piecesOf = (v: string) => v.split(/[^A-Za-z\d]+/).filter(Boolean);
/** One word of a language, or a name written like one. */
const isWord = (v: string) => v.length < 20 && (/^[A-Z]?[a-z]+$/.test(v) || /^[A-Z]+$/.test(v));
/** Nothing in it looks made by a machine: words, small numbers, versions, dates. */
const isOrdinary = (v: string) =>
  piecesOf(v).every((p) => /^\d{1,4}$/.test(p) || (/^[A-Za-z]{1,19}$/.test(p) && (p.match(/[a-z][A-Z]/g)?.length ?? 0) < 3) || (p.length < LONG && /^(?:[A-Za-z]+\d{1,3}|\d{1,3}[A-Za-z]{1,3})$/.test(p)));
/** So long and mixed that it is a key also without a name that says it. */
const isRandom = (v: string) =>
  /[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}/i.test(v) ||
  piecesOf(v).some((p) => p.length >= 32 || (/\d/.test(p) && ((p.length >= 16 && /[A-Za-z]/.test(p)) || (p.length >= 12 && /[a-z]/.test(p) && /[A-Z]/.test(p)))));
const isPath = (v: string) => /^(?:~|\.{0,2})?\/[\w./ @+-]*$|^[A-Za-z]:\\/.test(v);
const isAddress = (v: string) => /^[a-z][a-z\d+.-]*:\/\//i.test(v);
/** A host, or an address without user info and query. */
const isPlace = (v: string) => /^(?:[a-z\d-]{1,63}\.){1,9}[a-z]{2,}(?::\d+)?$/.test(v) || (isAddress(v) && !/[@?#]/.test(v)) || isPath(v);

export function reachOf(place: Place, name: string, value: string): Reach {
  if (!value.trim()) return "none";
  const named = namesCredential(name);
  const remote = place === "header" || place === "query";
  if (value.length >= LONG) {
    if (named && !isWord(value) && (!isPlace(value) || isRandom(value))) return "everywhere";
    if (!named && remote && !isOrdinary(value)) return "everywhere";
    // The credentials of an address are looked at one by one.
    if (!named && !remote && isRandom(value) && !isPath(value) && !isAddress(value)) return "everywhere";
  }
  if (!named && /^\d{1,3}$/.test(value)) return "none";
  return named || remote || !/^[a-z]+$/.test(value) ? "own" : "none";
}

type Value = [place: Place, name: string, value: string];

function plain(v: string) {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}

/** `name=value` or `name: value`, also with quotes and a scheme. Not the `:` of an address. */
const PAIR = /(?<![\w.-])([\w.-]{1,64})["']?\s?[=:]\s?["']?(?!\/\/)(?:(?:Bearer|Basic|Token)\s)?([^\s"';,&(){}]+)/gi;

/** A value and what stands in it, in the usual forms: `name=value` and `name: value` (also in JSON), an address, `user:password`, words in quotes. */
function inside([place, name, value]: Value, depth = 0): Value[] {
  const out: Value[] = [[place, name, value]];
  if (value.length > VALUE_MAX || depth > 3) return out;
  // One host is enough: an address with several does not parse.
  const address = value.replace(/(@[^,/?#@\s]*),[^/?#\s]*/, "$1");
  if (isAddress(address) && URL.canParse(address)) {
    const u = new URL(address);
    const add = (n: string, v: string) => out.push(["query", n, v], ["query", n, plain(v)]);
    add("", u.username);
    add("password", u.password);
    for (const p of [...u.search.slice(1).split("&"), u.hash.slice(1)]) add(p.includes("=") ? p.slice(0, p.indexOf("=")) : "", p.slice(p.indexOf("=") + 1));
    return out;
  }
  // Under a name like DSN or AUTH the name before the `:` is a user's.
  const [, password] = (namesCredential(name) && /^[^\s:@/]{1,64}:([^\s@]+)(?:@|$)/.exec(value)) || [];
  if (password) out.push([place, name, password]);
  const whole = /^([\w.-]{1,64})=(.*)$/s.exec(value);
  if (whole) out.push(...inside([place, whole[1]!, whole[2]!], depth + 1));
  for (const [, n, v] of value.matchAll(PAIR)) out.push([place, n!, v!]);
  for (const part of value.split(/[\s,;"'{}[\]()]+/)) if (part.length >= LONG && part !== value) out.push([place, name, part]);
  return out;
}

/** The values of a server's entry in `mcp_servers` that are hidden: `own` holds `everywhere`. `env`: of the process, for the names of variables. */
export function secretsOf(entry: Json, env: NodeJS.ProcessEnv = {}): { everywhere: string[]; own: string[] } {
  const found: Value[] = [];
  const add = (place: Place, name: string, value: unknown) => typeof value === "string" && found.push(...inside([place, name, value]));
  for (const [name, value] of Object.entries(entry.http_headers ?? {})) add("header", name, value);
  for (const [name, from] of Object.entries(entry.env_http_headers ?? {})) add("header", name, env[String(from)]);
  if (typeof entry.bearer_token_env_var === "string") add("header", "Authorization", env[entry.bearer_token_env_var]);
  for (const [name, value] of Object.entries(entry.env ?? {})) add("env", name, value);
  for (const v of Array.isArray(entry.env_vars) ? entry.env_vars : []) add("env", String(v?.name ?? v), env[String(v?.name ?? v)]);
  const args: unknown[] = Array.isArray(entry.args) ? entry.args : [];
  // `--token`, then its value.
  args.forEach((a, i) => add("arg", /^-/.test(String(a)) ? "" : (/^-[\w-]+$/.exec(String(args[i - 1]))?.[0] ?? ""), a));
  if (typeof entry.url === "string") found.push(...inside(["query", "", entry.url]).slice(1));
  const ranked = found.map((v) => [v[2], reachOf(...v)] as const);
  return { everywhere: [...new Set(ranked.filter(([, r]) => r === "everywhere").map(([v]) => v))], own: [...new Set(ranked.filter(([, r]) => r !== "none").map(([v]) => v))] };
}
