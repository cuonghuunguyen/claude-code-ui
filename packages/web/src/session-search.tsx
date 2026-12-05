// The sidebar's session search box (docs/spec.md "Sidebar search"): filter tags (chips) and free text in one field; `@` opens the filter names, a name opens its values.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { SearchIcon, XIcon } from "lucide-react";
import { useT } from "./i18n-react.ts";
import { addTag, parseSessionQuery, tagLabel, type FilterKey, type FilterTag } from "./session-filters.ts";
import type { ValueInputs } from "./session-suggest.ts";

type Option = { id: string; label: string; desc?: string };

/** The tags found in `raw` (complete tokens only unless `complete`) added to `tags`; the text without them. Undefined when there is none. */
function absorb(tags: FilterTag[], raw: string, complete: boolean): { tags: FilterTag[]; text: string } | undefined {
  const p = parseSessionQuery(raw, complete);
  if (!p.tags.length) return undefined;
  return { tags: p.tags.reduce(addTag, tags), text: p.text && /\s$/.test(raw) ? `${p.text} ` : p.text };
}

export function SessionSearch({ tags, text, onChange, inputRef, values }: { tags: FilterTag[]; text: string; onChange: (tags: FilterTag[], text: string) => void; inputRef: RefObject<HTMLInputElement | null>; values: () => ValueInputs }) {
  const t = useT();
  const listId = useId();
  const [caret, setCaret] = useState(0);
  const [selected, setSelected] = useState(0);
  // The list the user closed with Escape stays closed until the text or the caret moves.
  const [closed, setClosed] = useState<string>();
  const [focused, setFocused] = useState(false);
  const pending = useRef<number>(undefined);
  useEffect(() => {
    if (pending.current === undefined) return;
    inputRef.current?.setSelectionRange(pending.current, pending.current);
    setCaret(pending.current);
    pending.current = undefined;
  });

  // The suggestion logic is a lazy chunk, fetched on the first `@` at the caret.
  const [suggest, setSuggest] = useState<typeof import("./session-suggest.ts")>();
  const wantsList = focused && /(?:^|\s)@[^\s=]*(?:=\S*|="[^"]*)?$/.test(text.slice(0, caret));
  useEffect(() => {
    if (wantsList && !suggest) void import("./session-suggest.ts").then(setSuggest);
  }, [wantsList, suggest]);
  const token = focused && suggest ? suggest.activeFilterToken(text, caret) : undefined;
  const options: Option[] = !token || !suggest
    ? []
    : token.stage === "name"
      ? suggest.filterNames(token.query).map((k) => ({ id: k, label: `@${k}`, desc: suggest.filterDesc(k) }))
      : suggest.filterValues(token.key, token.query, suggest.valueContext(values()), tags).map((v) => ({ id: v.value, label: v.label }));
  const open = options.length > 0 && closed !== `${text}|${caret}`;
  const at = Math.min(selected, Math.max(options.length - 1, 0));
  const optionId = (i: number) => `${listId}-${i}`;

  const move = (to: string, tagList = tags, where = to.length) => {
    pending.current = where;
    setSelected(0);
    onChange(tagList, to);
  };
  const pick = (o: Option) => {
    if (!token) return;
    if (token.stage === "name") return move(`${text.slice(0, token.start)}@${o.id}=${text.slice(caret)}`, tags, token.start + o.id.length + 2);
    const before = text.slice(0, token.start);
    const after = text.slice(caret);
    const rest = /\s$/.test(before) && /^\s/.test(after) ? before + after.slice(1) : before + after;
    move(rest, addTag(tags, { key: token.key as FilterKey, value: o.id }), before.length);
  };
  const complete = () => {
    const found = absorb(tags, text, true);
    if (found) move(found.text, found.tags);
    return !!found;
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setSelected((at + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        pick(options[at]!);
        return;
      }
      if (e.key === "Escape") {
        // Closes the list only: a native search field would also clear its text.
        e.preventDefault();
        e.stopPropagation();
        setClosed(`${text}|${caret}`);
        return;
      }
    }
    if (e.key === "Enter" && complete()) e.preventDefault();
    if (e.key === "Backspace" && !text && tags.length && e.currentTarget.selectionStart === 0 && e.currentTarget.selectionEnd === 0) {
      e.preventDefault();
      pending.current = 0;
      onChange(tags.slice(0, -1), text);
    }
  };

  return (
    <div className="relative min-w-0 flex-1" data-testid="session-search-box">
      <div
        className="flex min-h-8 w-full flex-wrap items-center gap-1 rounded-md bg-secondary/60 py-0.5 pr-2 pl-8 text-sm hover:bg-secondary focus-within:bg-secondary focus-within:ring-2 focus-within:ring-ring max-md:min-h-11"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) {
            e.preventDefault();
            inputRef.current?.focus();
          }
        }}
      >
        <SearchIcon className="pointer-events-none absolute top-2.5 left-2 size-4 text-faint max-md:top-3.5" aria-hidden />
        {tags.map((tag) => (
          <span key={`${tag.key}=${tag.value}`} className="inline-flex max-w-full items-center rounded bg-muted pl-1.5 text-xs max-md:h-8 max-md:pl-2" data-testid="search-tag" data-key={tag.key}>
            <span className="truncate">{tagLabel(tag)}</span>
            <button
              type="button"
              aria-label={t("sidebar.filter.remove", { tag: tagLabel(tag) })}
              className="inline-grid size-5 shrink-0 cursor-pointer place-items-center rounded text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:-my-1.5 max-md:h-11 max-md:w-11"
              onClick={() => {
                onChange(tags.filter((x) => x !== tag), text);
                inputRef.current?.focus();
              }}
              data-testid="search-tag-remove"
            >
              <XIcon className="size-3" aria-hidden />
            </button>
          </span>
        ))}
        <input
          type="search"
          ref={inputRef}
          value={text}
          role="combobox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={open ? optionId(at) : undefined}
          onChange={(e) => {
            const raw = e.target.value;
            setCaret(e.target.selectionStart ?? raw.length);
            setSelected(0);
            setClosed(undefined);
            const found = absorb(tags, raw, false);
            if (found) move(found.text, found.tags);
            else onChange(tags, raw);
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            setClosed(undefined);
            complete();
          }}
          onKeyDown={onKeyDown}
          placeholder={tags.length ? undefined : t("sidebar.searchSessions")}
          aria-label={t("sidebar.searchSessionsAria")}
          className="h-7 min-w-16 flex-1 bg-transparent outline-none placeholder:text-muted-foreground max-md:h-11"
          data-testid="session-search"
          data-part="session-search"
        />
      </div>
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label={token!.stage === "name" ? t("sidebar.filter.names") : t("sidebar.filter.values", { key: token!.key })}
          className="absolute top-full right-0 left-0 z-50 mt-1 max-h-72 overflow-y-auto rounded-lg border bg-popover p-1 text-sm shadow-md"
          data-testid="search-suggestions"
        >
          {options.map((o, i) => (
            <li
              key={o.id}
              id={optionId(i)}
              role="option"
              aria-selected={i === at}
              ref={(el) => void (i === at && el?.scrollIntoView?.({ block: "nearest" }))}
              className={`flex cursor-pointer items-baseline gap-2 rounded-md px-2 py-1.5 max-md:min-h-11 max-md:items-center pointer-coarse:min-h-11 pointer-coarse:items-center ${i === at ? "bg-muted" : ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setSelected(i)}
              onClick={() => pick(o)}
              data-testid="search-suggestion"
            >
              <span className="shrink-0">{o.label}</span>
              {o.desc && <span className="truncate text-muted-foreground text-xs">{o.desc}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
