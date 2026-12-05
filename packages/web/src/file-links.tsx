// File references in markdown (docs/spec.md "Session view UX", "Editor"): inline code like `src/a.ts:12` and relative links open the Files tab.
import { createContext, createElement, use, useEffect, useState, type ComponentProps } from "react";
import { ArtifactLinkMenu, ArtifactUrlContext } from "./artifact-preview.tsx";
import { isClaudeUrl } from "./tools.ts";
import { defaultComponents, defaultRemarkPlugins, type Components } from "streamdown";
import { useT } from "./i18n-react.ts";
import { fileLinks, FILE_LINK, fileRef, linkRef, percentDecoded, resolveIn } from "./file-refs.ts";
import { CwdContext } from "./tool-card.tsx";

export { fileRef, linkRef, resolveBareName, resolveIn, SOURCE_EXT } from "./file-refs.ts";

/** Opens `path` in the Files tab, at `line` when given. Without a provider, file references stay plain text. */
export const FileLinkContext = createContext<((path: string, line?: number) => void) | undefined>(undefined);
/** Where relative references resolve (`base`) and what they must stay inside (`root`); the session cwd when absent. */
export const FileBaseContext = createContext<{ base: string; root: string } | undefined>(undefined);

/** Gives the URL of an image file (an `fs.media` answer): the markdown preview provides it; without one a relative image shows its alt text. */
export const FileImageContext = createContext<((path: string, cwd: string) => Promise<string>) | undefined>(undefined);

function LoadedImage({ path, alt }: { path: string; alt?: string }) {
  const t = useT();
  const load = use(FileImageContext);
  const cwd = use(CwdContext);
  const [url, setUrl] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    load?.(path, cwd).then((u) => live && setUrl(u), () => live && setFailed(true));
    return () => void (live = false);
  }, [path, load, cwd]);
  if (!url || failed) return <span className="text-muted-foreground">{alt || (failed ? t("files.image.unavailable") : "")}</span>;
  return <img src={url} alt={alt} loading="lazy" className="h-auto max-w-full rounded" onError={() => setFailed(true)} />;
}

function FileImage(props: ComponentProps<"img">) {
  const { base, root } = useTarget();
  const src = typeof props.src === "string" ? props.src : undefined;
  if (!src?.startsWith(FILE_LINK)) return createElement(defaultComponents.img as never, props as never);
  const path = base ? resolveIn(decodeURIComponent(src.slice(FILE_LINK.length)), base, root) : undefined;
  return path ? <LoadedImage path={path} alt={props.alt} /> : <span className="text-muted-foreground">{props.alt}</span>;
}

const REMARK = [...Object.values(defaultRemarkPlugins), fileLinks];

function useTarget() {
  const open = use(FileLinkContext);
  const cwd = use(CwdContext);
  const b = use(FileBaseContext);
  return { open, base: b?.base ?? cwd, root: b?.root ?? cwd };
}

const refClass = "cursor-pointer text-left underline decoration-dotted underline-offset-2 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring";

function FileCode(props: ComponentProps<"code">) {
  const t = useT();
  const { open, base, root } = useTarget();
  const text = typeof props.children === "string" ? props.children : undefined;
  const ref = open && base && text ? fileRef(text, base, root) : undefined;
  if (!ref) return createElement(defaultComponents.code as never, props as never);
  return (
    <button type="button" className={`rounded bg-muted px-1.5 py-0.5 font-mono text-sm ${refClass}`} title={t("files.openInDialog")} onClick={() => open!(ref.path, ref.line)}>
      {text}
    </button>
  );
}

function FileAnchor(props: ComponentProps<"a">) {
  const t = useT();
  const { open, base, root } = useTarget();
  const urls = use(ArtifactUrlContext);
  const href = props.href;
  // GH-512: the link of a previewable publish of this session offers Open in tab / Open on claude.ai.
  const partId = isClaudeUrl(href) ? urls?.get(href) : undefined;
  if (partId) return <ArtifactLinkMenu url={href!} partId={partId} className="text-primary underline" />;
  if (!href?.startsWith(FILE_LINK)) return createElement(defaultComponents.a as never, props as never);
  const target = decodeURIComponent(href.slice(FILE_LINK.length));
  const ref = open && base ? (fileRef(percentDecoded(target), base, root) ?? linkRef(target, base, root)) : undefined;
  if (!ref) return <span>{props.children}</span>;
  return (
    <button type="button" className={`text-primary ${refClass}`} title={t("files.openInDialog")} onClick={() => open!(ref.path, ref.line)}>
      {props.children}
    </button>
  );
}

/** Stable constants: MessageResponse re-renders on a new `children` only, and Streamdown compares these by identity. */
export const FILE_LINK_PROPS: { components: Components; remarkPlugins: typeof REMARK } = { components: { inlineCode: FileCode, a: FileAnchor, img: FileImage } as Components, remarkPlugins: REMARK };
