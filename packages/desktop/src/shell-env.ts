// The environment of the daemon the app starts. A GUI app on macOS and Linux gets a minimal PATH (no Homebrew, nvm, ~/.local/bin), so the login shell
// is asked once at start. Windows apps get the user's environment as it is.
import { spawn } from "node:child_process";

export type Env = Record<string, string>;
/** Separates what rc files print (motd, echo) from `env -0`. */
const MARKER = "\0__CUI_ENV__\0";
/** Change how the daemon or its Node.js behave: never passed on. */
const STRIPPED = ["PORT", "NODE_OPTIONS", "ELECTRON_RUN_AS_NODE"];
const TOOLS = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin";

export function parseEnv(out: string): Env | undefined {
  const at = out.lastIndexOf(MARKER);
  if (at < 0) return undefined;
  const pairs = out.slice(at + MARKER.length).split("\0").filter((e) => e.indexOf("=") > 0);
  return Object.fromEntries(pairs.map((e) => [e.slice(0, e.indexOf("=")), e.slice(e.indexOf("=") + 1)]));
}

export const withoutStripped = (env: Env): Env => Object.fromEntries(Object.entries(env).filter(([k]) => !STRIPPED.includes(k)));
export const fallbackEnv = (env: Env): Env => ({ ...env, PATH: env.PATH ? `${env.PATH}:${TOOLS}` : TOOLS });

/** What the login shell prints; the whole process group is killed at the timeout. */
export function askShell(shell: string, timeoutMs: number, env: Env): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(shell, ["-l", "-i", "-c", String.raw`printf '\0__CUI_ENV__\0'; /usr/bin/env -0`], { env, stdio: ["ignore", "pipe", "ignore"], detached: true });
    const chunks: Buffer[] = [];
    const timer = setTimeout(() => {
      try {
        process.kill(-child.pid!, "SIGKILL");
      } catch {
        // Already gone.
      }
      child.stdout.destroy();
      reject(new Error(`${shell} did not answer within ${timeoutMs / 1000} s`));
    }, timeoutMs);
    child.stdout.on("data", (d: Buffer) => chunks.push(d));
    child.on("error", (e) => (clearTimeout(timer), reject(e)));
    child.on("close", () => (clearTimeout(timer), resolve(Buffer.concat(chunks).toString("utf8"))));
  });
}

export async function resolveEnv(log: (message: string) => void): Promise<Env> {
  const own = Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined));
  if (process.platform === "win32") return withoutStripped(own);
  const shell = own.SHELL || (process.platform === "darwin" ? "/bin/zsh" : "/bin/bash");
  try {
    const env = parseEnv(await askShell(shell, 5000, withoutStripped(own)));
    if (env?.PATH) return withoutStripped(env);
    log("the login shell printed no PATH; using the app's environment");
  } catch (e) {
    log(`could not read the login shell environment (${(e as Error).message}); using the app's environment`);
  }
  return withoutStripped(fallbackEnv(own));
}
