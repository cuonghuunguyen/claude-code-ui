// Popup viewer: a modal dialog showing a file, a diff, a plan or the Changes view opened from the timeline or the palette
// (docs/spec.md "Session view UX"). Esc or Close closes it; focus is trapped and returns to the control that opened it.
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { MultiFileDiff } from "./diffs.tsx";
import { Dialog } from "@base-ui/react/dialog";
import type { EditorView } from "@codemirror/view";
import type { FsMediaResult, FsReadResult } from "@claude-ui/protocol";
import { Columns2Icon, ExternalLinkIcon, RotateCwIcon, Rows2Icon, SquareArrowOutUpRightIcon, XIcon } from "lucide-react";
import { MessageResponse } from "@/components/ai-elements/message";
import { Button } from "@/components/ui/button";
import { useNarrow } from "@/lib/use-narrow.ts";
import { cn } from "@/lib/utils";
import type { RepoList } from "./repo-choice.ts";
import { ChangesPanel, loadStyle, saveStyle, type DiffStyle } from "./changes-panel.tsx";
import type { connect, RequestError } from "./client.ts";
import { sessionDiffChoice } from "./diff-mode.ts";
import { readFailure, mediaKind } from "./files.ts";
import { CodeEditor } from "./files-panel.tsx";
import { shownPrompt } from "./config-dialog.tsx";
import { trapTab } from "./focus-trap.ts";
import { t } from "./i18n.ts";
import { useT } from "./i18n-react.ts";
import { MediaView } from "./media-view.tsx";
import { inDir, relPath } from "./paths.ts";
import type { SessionView } from "./store.ts";
import { CwdContext, DIFF_OPTIONS, InputDiff } from "./tool-card.tsx";
import { diffThemes } from "./code-palette.ts";
import { useColorTheme, useDark } from "./theme-react.ts";
import { callPath, type CompareSide, type ViewerTarget } from "./viewer.ts";

/** What this dialog shows: a file opens in the file dialog (file-dialog.tsx). */
type PopupTarget = Exclude<ViewerTarget, { kind: "file" }>;

type Client = ReturnType<typeof connect>;
const noop = () => {};

const title = (target: PopupTarget, cwd: string) => (target.kind === "diff" ? relPath(callPath(target.call), cwd) : target.kind === "compare" ? relPath(target.path, cwd) : target.kind === "plan" ? t("files.viewer.plan") : t("files.viewer.changes"));

/** `opener`: the element focused when the popup opened; focus returns to it on close, else to the prompt box. */
export function ViewerDialog({
  target,
  opener,
  client,
  cwd,
  view,
  sessionId,
  repos,
  ignoreSubmodules,
  project,
  onClose,
  onOpenInEditor,
  onOpenInTab,
}: {
  target: PopupTarget | undefined;
  opener?: HTMLElement | null;
  client: Client;
  cwd: string;
  view?: SessionView;
  sessionId?: string;
  /** `git.repos` of the pane's cwd (App); see ChangesPanel. */
  repos?: RepoList;
  ignoreSubmodules?: boolean;
  /** The project folder (key of the per-project commit message instruction). */
  project?: string;
  onClose: () => void;
  /** Opens `path` in the Files tab (at `line`) and closes the viewer. */
  onOpenInEditor: (path: string, line?: number) => void;
  /** Open in tab (GH-399; hidden when unset): the file as a main-area tab. */
  onOpenInTab?: (path: string) => void;
}) {
  // Keep the last target while the close transition runs, so the content does not vanish first.
  const last = useRef(target);
  if (target) last.current = target;
  // Same for the opener: App clears it with the target, and Base UI asks finalFocus after that render.
  const lastOpener = useRef(opener);
  if (target) lastOpener.current = opener;
  const shown = target ?? last.current;
  return (
    <Dialog.Root
      open={!!target}
      onOpenChange={(o, d) => {
        if (o) return;
        // Esc that CodeMirror's search panel already handled (it closes the panel) must not close the dialog.
        if (d.reason === "escape-key" && d.event.defaultPrevented) return d.cancel();
        onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-overlay" />
        <Dialog.Popup
          finalFocus={() => (lastOpener.current?.isConnected ? lastOpener.current : (shownPrompt() ?? true))}
          onKeyDown={trapTab}
          // App shortcuts and Esc (stop turn) skip while an aria-modal dialog shows; Base UI does not set it.
          aria-modal="true"
          data-testid="viewer-dialog"
          data-kind={shown?.kind}
          className="fixed inset-0 z-50 m-auto flex h-[min(100dvh-32px,90dvh)] w-[min(100vw-32px,1200px)] flex-col overflow-hidden rounded-2xl border bg-card text-foreground shadow-floating outline-none max-sm:h-dvh max-sm:w-full max-sm:rounded-none"
        >
          {shown && (
            <CwdContext value={cwd}>
              <Content target={shown} client={client} cwd={cwd} view={view} sessionId={sessionId} repos={repos} ignoreSubmodules={ignoreSubmodules} project={project} onOpenInEditor={onOpenInEditor} onOpenInTab={onOpenInTab} />
            </CwdContext>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Header({ text, children }: { text: string; children?: React.ReactNode }) {
  return (
    <div className="flex min-h-11 shrink-0 items-center gap-2 border-b py-1 pr-2 pl-4">
      <Dialog.Title className="min-w-0 flex-1 truncate font-medium text-[15px] tracking-[-0.13px]">{text}</Dialog.Title>
      {children}
      <DialogClose />
    </div>
  );
}

/** The X of a dialog header. */
export function DialogClose() {
  const t = useT();
  return (
    <Dialog.Close
      aria-label={t("files.close")}
      data-testid="viewer-close"
      className="grid size-7 shrink-0 place-items-center rounded-md text-faint outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring max-md:size-11 pointer-coarse:size-11"
    >
      <XIcon className="size-4" />
    </Dialog.Close>
  );
}

function Content({ target, client, cwd, view, sessionId, repos, ignoreSubmodules, project, onOpenInEditor, onOpenInTab }: { target: PopupTarget; client: Client; cwd: string; view?: SessionView; sessionId?: string; repos?: RepoList; ignoreSubmodules?: boolean; project?: string; onOpenInEditor: (path: string, line?: number) => void; onOpenInTab?: (path: string) => void }) {
  const t = useT();
  const text = title(target, cwd);
  switch (target.kind) {
    case "diff":
      return <DiffBody client={client} cwd={cwd} call={target.call} onOpenInEditor={onOpenInEditor} onOpenInTab={onOpenInTab} header={(extra) => <Header text={text}>{extra}</Header>} />;
    case "compare":
      return (
        <>
          <Header text={text} />
          <CompareBody path={target.path} old={target.old} new={target.new} />
        </>
      );
    case "plan":
      return (
        <>
          <Header text={text} />
          <div tabIndex={0} aria-label={t("files.viewer.plan")} data-testid="viewer-plan" className="min-h-0 flex-1 overflow-auto px-4 py-3 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
            <MessageResponse>{target.plan}</MessageResponse>
          </div>
        </>
      );
    case "changes":
      return (
        <>
          <Header text={text} />
          {view ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <ChangesPanel client={client} view={view} cwd={cwd} repos={repos} ignoreSubmodules={ignoreSubmodules} project={project} onOpen={onOpenInEditor} initialChoice={sessionId ? sessionDiffChoice.get(sessionId) : undefined} />
            </div>
          ) : (
            <p className="p-4 text-muted-foreground text-sm">{t("files.viewer.noSession")}</p>
          )}
        </>
      );
  }
}

/** Two versions of a file (Timeline "Compare with ..."): the diff view of the commit file diff, with the version names above. */
function CompareBody({ path, old, new: next }: { path: string; old: CompareSide; new: CompareSide }) {
  const t = useT();
  const colorTheme = useColorTheme();
  const dark = useDark();
  const narrow = useNarrow();
  const [drawn, setDrawn] = useState(false);
  // Stable file objects: @pierre/diffs re-parses and re-highlights the whole file on a new object.
  const files = useMemo(() => ({ old: { name: path, contents: old.content }, new: { name: path, contents: next.content } }), [path, old.content, next.content]);
  const options = useMemo(
    () => ({ ...DIFF_OPTIONS, theme: diffThemes(colorTheme), diffStyle: narrow ? ("unified" as const) : loadStyle(), themeType: dark ? ("dark" as const) : ("light" as const), disableFileHeader: true, onPostRender: () => setDrawn(true) }),
    [narrow, dark, colorTheme],
  );
  const same = old.content === next.content;
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="compare-diff">
      <div className="flex shrink-0 items-center gap-2 border-b px-4 py-1 text-muted-foreground text-xs">
        <span className="min-w-0 flex-1 truncate" title={old.label}>{old.label}</span>
        <span aria-hidden="true">↔</span>
        <span className="min-w-0 flex-1 truncate text-right" title={next.label}>{next.label}</span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto text-xs">
        {same ? <p className="p-2 text-muted-foreground">{t("files.timeline.noDifference")}</p> : (
          <>
            {!drawn && <p className="p-2 text-muted-foreground">{t("files.changes.loadingDiff")}</p>}
            <Suspense fallback={null}>
              <MultiFileDiff oldFile={files.old} newFile={files.new} options={options} />
            </Suspense>
          </>
        )}
      </div>
    </div>
  );
}

type Loaded = { kind: "text"; doc: string } | { kind: "media"; media: FsMediaResult } | { kind: "error"; text: string; notice: boolean };

type HeaderFn = (extra: React.ReactNode) => React.ReactNode;

/** Header buttons: the file in the Files tab (editable, with the tree), at `line` when the viewer shows one; and as a main-area tab (GH-399). */
function OpenInFiles({ path, line, onOpen, onTab, cwd }: { path: string; line?: number; onOpen?: (path: string, line?: number) => void; onTab?: (path: string) => void; cwd: string }) {
  const t = useT();
  if (!onOpen) return null;
  return (
    <>
      {onTab && inDir(path, cwd) && (
        <Button size="icon-sm" variant="ghost" className="max-md:size-11" onClick={() => onTab(path)} title={t("files.openInTab")} aria-label={t("files.openInTab")} data-testid="viewer-open-tab">
          <ExternalLinkIcon />
        </Button>
      )}
      <Button size="icon-sm" variant="ghost" className="max-md:size-11" onClick={() => onOpen(path, line)} title={t("files.viewer.openInFiles")} aria-label={t("files.viewer.openInFiles")} data-testid="viewer-open-editor">
        <SquareArrowOutUpRightIcon />
      </Button>
    </>
  );
}

/** The file read-only: CodeMirror, or the media viewer for images, SVG, video and audio. A snapshot at open; Reload re-reads it. */
function FileBody({ client, cwd, path, line, header, controls, onOpenInEditor, onOpenInTab }: { client: Client; cwd: string; path: string; line?: number; header: HeaderFn; controls?: React.ReactNode; onOpenInEditor?: (path: string, line?: number) => void; onOpenInTab?: (path: string) => void }) {
  const t = useT();
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<Loaded>();
  const viewRef = useRef<EditorView | undefined>(undefined);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        if (mediaKind(path)) {
          const media = await client.request<FsMediaResult>({ type: "fs.media", path });
          live && setLoaded({ kind: "media", media });
        } else {
          const r = await client.request<FsReadResult>({ type: "fs.read", path });
          live && setLoaded({ kind: "text", doc: r.content });
        }
      } catch (e) {
        live && setLoaded({ kind: "error", ...readFailure(e as RequestError) });
      }
    })();
    return () => {
      live = false;
    };
  }, [client, path, reload]);
  const reloadButton = (
    <Button size="icon-sm" variant="ghost" className="max-md:size-11" onClick={() => setReload((n) => n + 1)} title={t("files.reloadFromDisk")} aria-label={t("files.reloadFromDisk")}>
      <RotateCwIcon />
    </Button>
  );
  return (
    <>
      {header(
        <>
          {controls}
          <OpenInFiles path={path} line={line} onOpen={onOpenInEditor} onTab={onOpenInTab} cwd={cwd} />
          {reloadButton}
        </>,
      )}
      {!loaded ? (
        <p className="p-4 text-muted-foreground text-sm" role="status" data-testid="viewer-loading">
          {t("files.loadingFile")}
        </p>
      ) : loaded.kind === "error" ? (
        <p role={loaded.notice ? "status" : "alert"} className="p-4 text-muted-foreground text-sm" data-testid="viewer-error">
          {loaded.text}
        </p>
      ) : loaded.kind === "media" ? (
        <MediaView key={loaded.media.url} path={path} media={loaded.media} />
      ) : (
        <CodeEditor path={path} doc={loaded.doc} readOnly tabbable line={line} viewRef={viewRef} onChange={noop} onSave={noop} onSend={noop} />
      )}
    </>
  );
}

/** The call's diff; a switch shows the current file instead. */
function DiffBody({ client, cwd, call, header, onOpenInEditor, onOpenInTab }: { client: Client; cwd: string; call: Extract<ViewerTarget, { kind: "diff" }>["call"]; header: HeaderFn; onOpenInEditor?: (path: string, line?: number) => void; onOpenInTab?: (path: string) => void }) {
  const t = useT();
  const [show, setShow] = useState<"diff" | "file">("diff");
  const [chosen, setChosen] = useState<DiffStyle>(loadStyle);
  const narrow = useNarrow();
  const style: DiffStyle = narrow ? "unified" : chosen;
  const switcher = (
    <div className="flex rounded-md bg-secondary p-0.5" role="group" aria-label={t("files.viewer.view")}>
      {(["diff", "file"] as const).map((s) => (
        <Button
          key={s}
          size="sm"
          variant="ghost"
          aria-pressed={show === s}
          className={cn("max-md:h-11", show === s && "bg-card shadow-xs hover:bg-card")}
          onClick={() => setShow(s)}
          data-testid={`viewer-show-${s}`}
        >
          {s === "diff" ? t("files.viewer.diff") : t("files.viewer.file")}
        </Button>
      ))}
    </div>
  );
  const styles = show === "diff" && !narrow && (
    <div className="flex rounded-md bg-secondary p-0.5" role="group" aria-label={t("files.diffView")}>
      {(["unified", "split"] as const).map((s) => (
        <Button
          key={s}
          size="icon-sm"
          variant="ghost"
          aria-pressed={style === s}
          aria-label={s === "unified" ? t("files.diffUnified") : t("files.diffSplit")}
          title={s === "unified" ? t("files.diffUnified") : t("files.diffSplit")}
          className={cn(style === s && "bg-card shadow-xs hover:bg-card")}
          onClick={() => (setChosen(s), saveStyle(s))}
          data-testid={`viewer-diff-${s}`}
        >
          {s === "unified" ? <Rows2Icon /> : <Columns2Icon />}
        </Button>
      ))}
    </div>
  );
  if (show === "file") return <FileBody client={client} cwd={cwd} path={callPath(call)} header={header} controls={switcher} onOpenInEditor={onOpenInEditor} onOpenInTab={onOpenInTab} />;
  return (
    <>
      {header(
        <>
          {switcher}
          {styles}
          <OpenInFiles path={callPath(call)} onOpen={onOpenInEditor} onTab={onOpenInTab} cwd={cwd} />
        </>,
      )}
      <div tabIndex={0} aria-label={t("files.viewer.diff")} className="min-h-0 flex-1 overflow-auto p-2 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
        <InputDiff tool={call.tool} input={call.input} diffStyle={style} />
      </div>
    </>
  );
}
