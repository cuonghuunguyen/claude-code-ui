// Sidebar session search filters (docs/spec.md "Sidebar search"): `@key=value` tags typed or picked from suggestions.
import { ENGINES, type Engine } from "@claude-ui/protocol";
import { ENGINE_NAME } from "./engine-tag.tsx";
import { t, type Key } from "./i18n.ts";

export const FILTER_KEYS = ["project", "side", "branch", "engine", "status"] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];
export type FilterTag = { key: FilterKey; value: string };
export const STATUS_VALUES = ["running", "attention", "archived"] as const;
export type StatusValue = (typeof STATUS_VALUES)[number];
export type ParsedQuery = { tags: FilterTag[]; text: string };

const STATUS_KEY = { running: "sidebar.filter.status.running", attention: "sidebar.filter.status.attention", archived: "sidebar.filter.status.archived" } as const satisfies Record<StatusValue, Key>;

export const isKey = (k: string): k is FilterKey => (FILTER_KEYS as readonly string[]).includes(k);
export const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The status label in the UI language. */
export const statusLabel = (v: StatusValue) => t(STATUS_KEY[v]);

/** A typed value as its canonical form: an engine by id or name, a status by id or label; anything else stays as typed. */
function canonical(key: FilterKey, value: string): string {
  if (key === "engine") return ENGINES.find((e) => same(e, value) || same(ENGINE_NAME[e], value)) ?? value;
  if (key === "status") return STATUS_VALUES.find((s) => same(s, value) || same(statusLabel(s), value)) ?? value;
  return value;
}

/** The display text of a tag value (an engine name, a status label). */
export function valueLabel(tag: FilterTag): string {
  if (tag.key === "engine") return ENGINE_NAME[tag.value as Engine] ?? tag.value;
  if (tag.key === "status") return STATUS_VALUES.includes(tag.value as StatusValue) ? statusLabel(tag.value as StatusValue) : tag.value;
  return tag.value;
}

/** The chip text: `project: shop`. */
export const tagLabel = (tag: FilterTag) => `${tag.key}: ${valueLabel(tag)}`;

/** `@key=value`, quoted when the value has whitespace. */
export const formatTag = (tag: FilterTag) => `@${tag.key}=${/\s/.test(tag.value) ? `"${tag.value}"` : tag.value}`;

/**
 * The sidebar search: `@project=<name>`, `@side=`, `@branch=`, `@engine=`, `@status=` (quotes for spaces) anywhere in the query are tags; the rest is `text`.
 * An empty value, an unknown key or a token inside a word is plain text. `complete: false` (while typing) keeps a token at the very end of the query as text.
 */
export function parseSessionQuery(query: string, complete = true): ParsedQuery {
  const re = new RegExp(`(^|\\s)@(${FILTER_KEYS.join("|")})=(?:"([^"]+)"|([^\\s"]\\S*))(?=\\s${complete ? "|$" : ""})`, "gi");
  const tags: FilterTag[] = [];
  const rest = query.replace(re, (_m, _lead: string, key: string, quoted: string | undefined, bare: string | undefined) => {
    const k = key.toLowerCase() as FilterKey;
    tags.push({ key: k, value: canonical(k, (quoted ?? bare)!) });
    return " ";
  });
  return { tags, text: rest.replace(/\s+/g, " ").trim() };
}

/** Adds a tag: a duplicate (same key and value, case-insensitive) is dropped; `archived` and `running`/`attention` exclude each other (the archived view lists archived sessions only). */
export function addTag(tags: FilterTag[], tag: FilterTag): FilterTag[] {
  if (tags.some((x) => x.key === tag.key && same(x.value, tag.value))) return tags;
  const live = (x: FilterTag) => x.key === "status" && x.value !== "archived";
  const archived = (x: FilterTag) => x.key === "status" && x.value === "archived";
  if (tag.key !== "status") return [...tags, tag];
  return [...tags.filter((x) => (tag.value === "archived" ? !live(x) : !archived(x))), tag];
}
