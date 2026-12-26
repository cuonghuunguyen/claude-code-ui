// Which values of an MCP server's configuration are credentials (docs/spec.md "Config dialogs", Codex): the one rule, by the name of a value, its place and its form.

type Json = Record<string, any>;

/** Where a value stands. `query` also: the user name of an address. */
export type Place = "env" | "arg" | "header" | "query";
/** `everywhere`: hidden in every text of Codex. `own`: only in a text about its server, because it can be an ordinary word of others. */
export type Reach = "everywhere" | "own" | "none";

/** Shorter ones are hidden only as whole words, in a text about their server. */
export const LONG = 8;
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

export function reachOf(place: Place, name: string, value: string): Reach {
  if (!value.trim()) return "none";
  const named = namesCredential(name);
  const remote = place === "header" || place === "query";
  if (value.length >= LONG) {
    if (named && !isWord(value) && (!isPath(value) || isRandom(value))) return "everywhere";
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

/** `v` and what stands in it: the token after `Bearer`, `name=value` pairs, user info and query of an address. */
function inside([place, name, value]: Value): Value[] {
  const out: Value[] = [[place, name, value]];
  if (isAddress(value) && URL.canParse(value)) {
    const u = new URL(value);
    const add = (n: string, v: string) => out.push(["query", n, v], ["query", n, plain(v)]);
    add("", u.username);
    add("password", u.password);
    for (const p of [...u.search.slice(1).split("&"), u.hash.slice(1)]) add(p.includes("=") ? p.slice(0, p.indexOf("=")) : "", p.slice(p.indexOf("=") + 1));
    return out;
  }
  const whole = /^([\w.-]+)=(.*)$/s.exec(value);
  if (whole) out.push(...inside([place, whole[1]!, whole[2]!]));
  else for (const [, n, v] of value.matchAll(/([\w.-]+)=([^\s;&,"']+)/g)) out.push([place, n!, v!]);
  for (const part of value.split(/[\s,;]+/)) if (part.length >= LONG && part !== value) out.push([place, name, part]);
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
