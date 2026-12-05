import { FORMAT_KEYS } from "./markdown-format.ts";
export { FORMAT_KEYS };
import { useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { BoldIcon, CodeIcon, ItalicIcon, LinkIcon, ListIcon, SquareCodeIcon } from "lucide-react";
import { type MarkdownFormat } from "./markdown-format.ts";
import { applyFormat } from "./markdown-apply.ts";
export { applyFormat };
import { IS_MAC, keyLabels, matchesKey } from "./shortcuts.ts";
import { GHOST } from "./toolbar.tsx";
import { type Key } from "./i18n.ts";
import { useT } from "./i18n-react.ts";

/** Not in `KEYS`: `mod+b` is the sidebar there; inside the prompt box it formats instead. */

/** Ctrl/Cmd+B, I, E in the prompt box: format and prevent the browser and the global shortcuts. */
export function formatShortcut(e: KeyboardEvent<HTMLTextAreaElement>): boolean {
  const f = (Object.keys(FORMAT_KEYS) as (keyof typeof FORMAT_KEYS)[]).find((k) => matchesKey(FORMAT_KEYS[k], e.nativeEvent));
  if (!f) return false;
  e.preventDefault();
  applyFormat(e.currentTarget, f);
  return true;
}

const ICON = "size-4";
const BUTTONS: { format: MarkdownFormat; name: Key; icon: ReactNode; key?: keyof typeof FORMAT_KEYS }[] = [
  { format: "bold", name: "session.markdownToolbar.bold", icon: <BoldIcon className={ICON} />, key: "bold" },
  { format: "italic", name: "session.markdownToolbar.italic", icon: <ItalicIcon className={ICON} />, key: "italic" },
  { format: "code", name: "session.markdownToolbar.code", icon: <CodeIcon className={ICON} />, key: "code" },
  { format: "codeBlock", name: "session.markdownToolbar.codeBlock", icon: <SquareCodeIcon className={ICON} /> },
  { format: "link", name: "session.markdownToolbar.link", icon: <LinkIcon className={ICON} /> },
  { format: "bulletList", name: "session.markdownToolbar.bulletList", icon: <ListIcon className={ICON} /> },
];

/** Formatting row at the top of the prompt box: plain-text markdown edits, no WYSIWYG. One Tab stop, arrows move (WAI-ARIA toolbar). */
export function MarkdownToolbar({ input, disabled }: { input: RefObject<HTMLTextAreaElement | null>; disabled?: boolean }) {
  const t = useT();
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    const n = BUTTONS.length;
    const next = { ArrowRight: (active + 1) % n, ArrowLeft: (active + n - 1) % n, Home: 0, End: n - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    setActive(next);
    refs.current[next]?.focus();
  };
  return (
    <div role="toolbar" aria-label={t("session.markdownToolbar.label")} data-testid="markdown-toolbar" data-part="markdown-toolbar" className="flex items-center gap-1 px-2 pt-2 pointer-coarse:gap-2" onKeyDown={move}>
      {BUTTONS.map((b, i) => {
        const spec = b.key && FORMAT_KEYS[b.key];
        const letter = spec ? keyLabels(spec)[1]! : "";
        return (
          <button
            key={b.format}
            ref={(el) => void (refs.current[i] = el)}
            type="button"
            aria-label={t(b.name)}
            title={spec ? `${t(b.name)} (${IS_MAC ? `⌘${letter}` : `Ctrl+${letter}`})` : t(b.name)}
            aria-keyshortcuts={spec ? `${IS_MAC ? "Meta" : "Control"}+${letter}` : undefined}
            data-testid={`format-${b.format}`}
            disabled={disabled}
            tabIndex={i === active ? 0 : -1}
            className={`${GHOST} flex w-7 shrink-0 items-center justify-center px-0! max-md:h-11! max-md:w-11 pointer-coarse:w-11`}
            onMouseDown={(e) => e.preventDefault()}
            onFocus={() => setActive(i)}
            onClick={() => input.current && applyFormat(input.current, b.format)}
          >
            {b.icon}
          </button>
        );
      })}
    </div>
  );
}
