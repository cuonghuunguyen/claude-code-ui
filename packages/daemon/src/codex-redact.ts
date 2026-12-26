// What Codex says about itself, without credentials (docs/spec.md "Codex engine", "Login"): every text of the child that becomes ours goes through here.
import { plainText, redactSecrets } from "./terminal-text.ts";

const MARK = "[redacted]";
/** Shorter ones would hide parts of ordinary words. */
const KNOWN_MIN = 4;
const NAME = String.raw`[\w-]{0,64}(?:token|secret|passw(?:or)?d|api_?-?key|authorization|cookie|credentials?|private_?-?key|user_?-?code|device_?-?code|device_?-?auth_?-?id)[\w-]{0,64}`;
const RULES: [RegExp, string | ((found: string) => string)][] = [
  // `"access_token": "…"`, also inside a JSON string (`\"access_token\":\"…\"`), also cut before its end.
  [new RegExp(String.raw`(\\{0,8}["']${NAME}\\{0,8}["']\s*[:=]\s*)\\{0,8}["'](?:\\.|[^"'\\])*["']?`, "gi"), `$1"${MARK}"`],
  // A header line: its value has spaces.
  [/\b((?:set-)?cookie|(?:proxy-)?authorization)(\s*[:=]\s*)(?!\[redacted\])[^\r\n]+/gi, `$1$2${MARK}`],
  // The codes of a sign-in, before Codex has told them: `user_code: ABCD-1234`, `user_code: Some("…")`.
  [/\b((?:user|device)_?-?(?:code|auth_?-?id)\s*[:=]\s*(?:Some\()?)(?!["']?\[redacted\])["']?[^\s"',;)}]+["']?/gi, `$1${MARK}`],
  // A value of the wrong type in a configuration file: `invalid type: string "…", expected a map`.
  [/\b(invalid (?:type|value): string )\\{0,8}"(?:\\.|[^"\\])*"?/gi, `$1"${MARK}"`],
  // A key that its provider already shortened (`sk-abc***xyz`).
  [/\bsk-[\w*-]{8,}/g, MARK],
  // Query and fragment of an address. The whole address is one match: looking for its `?` from each `://` is quadratic.
  [/[a-z][a-z0-9+.-]{0,31}:\/\/[^\s"<>]*/gi, (address) => address.replace(/[?#].*/s, `?${MARK}`)],
];

/** No error is so long. A server can send any length, Codex passes it on and keeps it. */
export const TEXT_MAX = 20_000;
/** What the cut can leave of a credential stands in the last characters. */
const CUT_MARGIN = 1000;

/** `s` without what has the form of a credential. Exported for its test: `text()` never gives it more than `TEXT_MAX` and the margin. */
export function hideForms(s: string): string {
  let out = s;
  for (const [re, to] of RULES) out = out.replace(re, to as string);
  return out;
}

export type CodexRedact = {
  /** A value that is secret now: a key on its way, an address, a code. The returned function forgets it. */
  add(secret: string): () => void;
  text(s: string): string;
};

/** The forms in which a text can repeat `secret`. An address: also its parameters. */
function forms(secret: string): string[] {
  const all = [secret, encodeURIComponent(secret), JSON.stringify(secret).slice(1, -1), secret.replaceAll("-", "")];
  if (URL.canParse(secret)) for (const v of new URL(secret).searchParams.values()) if (v.length >= 8) all.push(v, encodeURIComponent(v));
  return all.filter((f) => f.length >= KNOWN_MIN);
}

export function createCodexRedact(): CodexRedact {
  const known = new Set<string[]>();
  return {
    add(secret) {
      const f = forms(secret);
      known.add(f);
      return () => void known.delete(f);
    },
    text(s) {
      // Without colour codes: they would stand between a name and its value.
      const long = s.length > TEXT_MAX;
      let out = plainText(long ? s.slice(0, TEXT_MAX + CUT_MARGIN) : s);
      const values = [...known].flat().sort((a, b) => b.length - a.length);
      // One pass, so no value is found inside the mark of another.
      if (values.length) out = out.replace(new RegExp(values.map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "gi"), MARK);
      out = redactSecrets(hideForms(out), []).text;
      return long ? `${out.slice(0, Math.min(TEXT_MAX, Math.max(0, out.length - CUT_MARGIN)))}…` : out;
    },
  };
}
