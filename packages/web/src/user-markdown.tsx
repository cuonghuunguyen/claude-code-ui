import { useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { useMarkdownPlugins } from "./markdown-plugins-react.ts";
import { defaultRehypePlugins, defaultRemarkPlugins, type Streamdown } from "streamdown";
import { MessageResponse } from "./components/ai-elements/message.tsx";
import { useAddonFenceRenderers } from "./addon-render.tsx";
import { codeOf, unwatchBlock, watchBlock } from "./user-code-paint.ts";
import { keyOf, LONG_CODE, remarkLineBreaks, userCodeFor } from "./user-markdown-plugins.ts";

export { LONG_CODE, remarkLineBreaks };

type Plugins<K extends "remarkPlugins" | "rehypePlugins"> = NonNullable<ComponentProps<typeof Streamdown>[K]>;


// Module constants: MessageResponse is memoized on `children` only.
const { raw: _raw, ...SAFE_REHYPE } = defaultRehypePlugins;
/** Typed HTML (`<Button>`) stays visible text: the default `raw` plugin would drop or restructure it. */
export const USER_REHYPE_PLUGINS = Object.values(SAFE_REHYPE) as Plugins<"rehypePlugins">;
export const USER_REMARK_PLUGINS = [...Object.values(defaultRemarkPlugins), remarkLineBreaks] as Plugins<"remarkPlugins">;

/** A user message's text as markdown, through the same renderer as assistant text (code beyond the first 1200 characters painted when idle). */
export function UserMarkdown({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [own] = useState(() => {
    /** Watched blocks of this message and the key (language and code) each was watched for. */
    const watched = new Map<HTMLElement, string>();
    let queued = false;
    // The message's plain blocks whose code was deferred (by language and code: two equal blocks are both watched; a block
    // whose code changed is watched again).
    const scan = () => {
      queued = false;
      const root = ref.current;
      if (!root) return;
      for (const el of watched.keys()) if (!root.contains(el)) (unwatchBlock(el), watched.delete(el));
      for (const el of root.querySelectorAll<HTMLElement>('[data-streamdown="code-block"]')) {
        const lines = el.querySelector("code");
        const key = lines && keyOf({ language: el.dataset.language ?? "", code: codeOf(lines) });
        if (watched.get(el) === key) continue;
        if (watched.has(el)) (unwatchBlock(el), watched.delete(el));
        if (!key || !own.deferred.has(key)) continue;
        watched.set(el, key);
        watchBlock(el);
      }
    };
    const unwatchAll = () => {
      for (const el of watched.keys()) unwatchBlock(el);
      watched.clear();
    };
    const own = { deferred: new Set<string>(), onDeferred: () => queued || ((queued = true), queueMicrotask(scan)), scan, unwatchAll };
    return own;
  });
  const renderers = useAddonFenceRenderers();
  // The code plugin (shiki) loads when the text has a fence; until then the blocks are plain.
  const loaded = useMarkdownPlugins(text);
  const codePlugin = useMemo(() => loaded.code && userCodeFor(loaded.code, own.deferred, own.onDeferred), [loaded.code, own]);
  const plugins = useMemo(() => ({ ...loaded, ...(codePlugin && { code: codePlugin }), ...(renderers.length && { renderers }) }), [loaded, codePlugin, renderers]);
  useEffect(() => {
    own.scan();
    return own.unwatchAll;
  }, [own]);
  return (
    <div ref={ref} className="contents">
      <MessageResponse mode="static" plugins={plugins} remarkPlugins={USER_REMARK_PLUGINS} rehypePlugins={USER_REHYPE_PLUGINS}>
        {text}
      </MessageResponse>
    </div>
  );
}
