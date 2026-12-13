<script lang="ts">
  // The editor body of one file tab: conflict bar, error, notice, media, header (breadcrumb, markdown view, Save, `place`), CodeEditor, markdown preview. Files panel, file dialog and the file tab show it.
  import MessageSquarePlusIcon from "@lucide/svelte/icons/message-square-plus";
  import TextQuoteIcon from "@lucide/svelte/icons/text-quote";
  import type { EditorView } from "codemirror";
  import { untrack, type Snippet } from "svelte";
  import type { FsMediaResult, GitBlameResult, GitRepo } from "@claude-ui/protocol";
  import { blameEntries, type BlameEntry } from "@web/blame.ts";
  import type { RequestError } from "@web/client.ts";
  import { selectionMention, selectionQuote } from "@web/editor-doc.ts";
  import type { EditorStore } from "@web/editor-store.ts";
  import { repoOfPath } from "@web/file-tree-model.ts";
  import { fileSize, isDirty, isHtml, isMarkdown, loadMdView, mediaKind, pin, saveMdView, type MdView } from "@web/files.ts";
  import { editorHeadRect, type EditorSel } from "@web/files-panel-editor.ts";
  import { baseName, dirName, relPath, repoDir } from "@web/paths.ts";
  import type { RepoList } from "@web/repo-choice.ts";
  import FileIcon from "@/components/app/file-icon.svelte";
  import { Badge } from "@/components/ui/badge";
  import { Button } from "@/components/ui/button";
  import { FileBaseContext, FileImageContext, FileLinkContext } from "@/lib/context";
  import { editorStore } from "@/lib/runes/editor-store.svelte";
  import { t } from "@/lib/runes/i18n.svelte";
  import { narrow as narrowRune } from "@/lib/runes/narrow.svelte";
  import { panelAsk } from "@/lib/runes/panel-ask.svelte";
  import MessageResponse from "@/markdown/message-response.svelte";
  import FilePageFrame from "@/transcript/artifact-preview-file-page-frame.svelte";
  import SelectionMenu from "@/transcript/selection-menu.svelte";
  import { menuGate } from "@/transcript/selection-menu.svelte.ts";
  import Breadcrumb from "./files-panel-breadcrumb.svelte";
  import CodeEditor from "./files-panel-code-editor.svelte";
  import { FILE_LINK_PROPS } from "./file-links.ts";
  import MediaView from "./media-view.svelte";
  import type { Client } from "./files-panel.types.ts";

  interface Props {
    store: EditorStore;
    path: string;
    cwd: string;
    client: Client;
    /** Annotate (GH-564): the repositories of the cwd (the toggle shows for a file inside one) and the click on a commit. */
    repos?: RepoList;
    onOpenCommit?: (repo: GitRepo, hash: string) => void;
    /** The mounted CodeEditor's view (the selection menu and Alt+K read it); one ref per mounted editor. */
    viewRef: { current: EditorView | undefined };
    /** Without it (a standalone file tab, GH-1112) there is no "Add to chat", no Quote and no Alt+K. */
    onSend?: (mention: string) => void;
    /** A breadcrumb folder was clicked; without it the path is plain text. */
    onFolder?: (dir: string) => void;
    /** A link of the markdown preview to a file. */
    onLink: (path: string, line?: number) => void;
    /** The header's last button(s): Pop out, Open in editor, Move to Files. */
    place?: Snippet;
  }

  let { store, path, cwd, client, viewRef, onSend, onFolder, onLink, place, repos, onOpenCommit }: Props = $props();

  const snap = editorStore(() => store);
  const tabs = $derived(snap.current.tabs);
  const sourceOnly = $derived(snap.current.sourceOnly);
  const goto = $derived(snap.current.goto);
  const draftsNotKept = $derived(snap.current.draftsNotKept);
  const active = $derived(tabs[path]);

  // The selection menu (Add to chat, Quote): shown 150 ms after the selection stops changing; the head is where the drag ended.
  let sel = $state<EditorSel>();
  $effect(() => {
    void path;
    sel = undefined;
  });
  // `seq` counts every report: selecting the same range again after Escape shows the menu again.
  let seq = $state(0);
  const gate = menuGate(
    () => `${path}:${seq}`,
    () => !!sel,
  );
  let mdView = $state<MdView>(loadMdView());
  const narrow = narrowRune();
  const imageUrl = (p: string) => client.request<FsMediaResult>({ type: "fs.media", path: p }).then((m) => m.url);
  const md = $derived(!!active && !active.media && isMarkdown(path));
  /** Split needs room: below md it shows Preview. */
  const view: MdView = $derived(!md ? "source" : sourceOnly === path ? "source" : mdView === "split" && narrow.current ? "preview" : mdView);
  const mdModes = $derived(narrow.current ? (["source", "preview"] as const) : (["source", "preview", "split"] as const));
  const previewDoc = $derived(active?.draft ?? "");
  /** GH-1020: an HTML file tab shows its source or, per tab, the rendered page. */
  const html = $derived(!!active && !active.media && isHtml(path));
  const htmlPreview = $derived(html && active?.htmlView === "preview");

  // The markdown preview resolves its file links against this file's folder; the values follow the file shown.
  FileBaseContext.set({
    get base() {
      return dirName(path);
    },
    get root() {
      return cwd;
    },
  });
  FileLinkContext.set((p, line) => onLink(p, line));
  FileImageContext.set((p) => imageUrl(p));

  $effect(() => {
    void view;
    void htmlPreview;
    untrack(() => viewRef.current?.requestMeasure());
  });
  // A jump to a line (a search hit, a problem) shows the source it points into.
  $effect(() => {
    const g = goto;
    const p = path;
    untrack(() => {
      if (g?.path !== p || !htmlPreview) return;
      store.setHtmlView(p, "source");
      if (active?.notice) store.clearGoto(); // no editor mounts to consume it
    });
  });

  // Annotate: git blame of the saved file in its own repository; re-run on a new disk version (save, outside write). Kept across tabs, not persisted.
  let annotate = $state(false);
  let blame = $state<{ path: string; entries: BlameEntry[] }>();
  let annotateNotice = $state<string>();
  const repo = $derived(onOpenCommit && repos?.list ? repoOfPath(path, repos.list, cwd) : undefined);
  // GH-722: the palette's Annotate (Blame) toggles it for the file the asking editor shows.
  panelAsk(
    () => "annotate",
    (a) => {
      if (a.path !== path || !repo) return false;
      annotate = !annotate;
    },
  );
  const top = $derived(repo ? repoDir(cwd, repo.rel) : undefined);
  const rel = $derived(top ? relPath(path, top).replaceAll("\\", "/") : undefined);
  const text = $derived(!!active && !active.media);
  // A value of its own: typing replaces `active` (the draft) but not the disk version, and must not run the blame again.
  const mtime = $derived(active?.mtime);
  // The `path` prop is an expression of the parent's state: reading it directly would rerun the effect for any change of that state.
  const pathKey = $derived(path);
  $effect(() => {
    const deps = [annotate, pathKey, mtime, top, rel, text];
    void deps;
    return untrack(() => {
      annotateNotice = undefined;
      if (!annotate || !top || !rel || !text) return void (blame = undefined);
      const tab = store.get().tabs[path];
      if (tab && isDirty(tab)) return void ((blame = undefined), (annotateNotice = t("files.annotate.saveFirst")));
      let live = true;
      client.request<GitBlameResult>({ type: "git.blame", cwd: top, exact: true, path: rel }).then(
        (r) => {
          if (!live) return;
          const now = store.get().tabs[path];
          if (!r.blame) return void (blame = undefined);
          if (now && isDirty(now)) return void ((blame = undefined), (annotateNotice = t("files.annotate.saveFirst")));
          blame = { path, entries: blameEntries(r.blame, (now?.draft ?? "").split(/\r\n|\r|\n/).length) };
        },
        (e: RequestError) => {
          if (!live) return;
          blame = undefined;
          annotateNotice = e.code === "too_large" ? t("files.annotate.tooLarge", { size: e.size === undefined ? "" : ` (${fileSize(e.size)})` }) : e.message;
        },
      );
      return () => void (live = false);
    });
  });

  const send = () => viewRef.current && onSend?.(selectionMention(viewRef.current.state, path, cwd));
  const quote = () => {
    const q = viewRef.current && selectionQuote(viewRef.current.state);
    if (q) onSend?.(q);
  };
</script>

{#snippet addIcon()}<MessageSquarePlusIcon />{/snippet}
{#snippet quoteIcon()}<TextQuoteIcon />{/snippet}

{#snippet placeHeader()}
  {#if place}
    <div class="flex min-h-10 shrink-0 items-center justify-end border-b px-3 py-1" data-testid="file-path-header">
      {@render place()}
    </div>
  {/if}
{/snippet}

{#snippet htmlToggle()}
  <div class="flex rounded-md bg-secondary p-0.5" role="group" aria-label={t("files.panel.htmlView")}>
    {#each ["source", "preview"] as const as m (m)}
      <Button
        size="sm"
        variant="ghost"
        aria-pressed={(m === "preview") === htmlPreview}
        class={`max-md:h-11 pointer-coarse:h-11 ${(m === "preview") === htmlPreview ? "bg-card shadow-xs hover:bg-card" : ""}`}
        onclick={() => store.setHtmlView(path, m)}
        data-testid={`html-view-${m}`}
      >
        {m === "source" ? t("files.panel.source") : t("files.panel.preview")}
      </Button>
    {/each}
  </div>
{/snippet}

{#snippet htmlFrame()}
  <div class="flex min-h-0 min-w-0 flex-1 flex-col p-2" data-testid="html-preview">
    <FilePageFrame {path} {cwd} {client} title={baseName(path)} dirty={!!active && isDirty(active)} />
  </div>
{/snippet}

{#if active}
  {#if active.notice}
    {#if html}
      <div class="flex min-h-10 shrink-0 flex-wrap items-center gap-2 border-b px-3 py-1 text-xs" data-testid="file-path-header">
        {@render htmlToggle()}
        <span class="flex-1"></span>
        {@render place?.()}
      </div>
    {:else}
      {@render placeHeader()}
    {/if}
    {#if htmlPreview}{@render htmlFrame()}{/if}
    {#if !htmlPreview}
      <div class="m-auto flex max-w-full flex-col items-center gap-1 p-4 text-center" data-testid="file-notice" role="status">
        <FileIcon {path} class="mb-1 size-8" />
        <div class="w-full max-w-full text-xs">
          <Breadcrumb {path} {cwd} {onFolder} />
        </div>
        <span class="text-foreground text-sm">{active.notice}</span>
        {#if active.noticeHint}<span class="text-muted-foreground text-xs">{active.noticeHint}</span>{/if}
      </div>
    {/if}
  {:else}
    <div class="flex min-h-0 flex-1 flex-col">
      {#if active.conflict}
        <div class="flex flex-wrap items-center gap-2 border-b bg-warning/10 px-2 py-1.5 text-xs" role="alert" data-testid="editor-conflict">
          <span class="flex-1">{t("files.panel.conflict")}</span>
          <Button size="xs" variant="outline" class="max-md:h-11 pointer-coarse:h-11" onclick={() => store.reload(path)}>
            {t("files.reloadFromDisk")}
          </Button>
          <Button size="xs" variant="outline" class="max-md:h-11 pointer-coarse:h-11" onclick={() => void store.save(path, true)}>
            {t("files.panel.overwrite")}
          </Button>
        </div>
      {/if}
      {#if active.error}<p class="border-b px-2 py-1 text-destructive text-xs">{active.error}</p>{/if}
      {#if draftsNotKept}<p class="border-b px-2 py-1 text-destructive text-xs">{t("files.panel.draftsNotKept")}</p>{/if}
      {#if active.media}
        {@render placeHeader()}
        {#key active.media.url}
          <MediaView {path} media={active.media} onShowSource={mediaKind(path) === "svg" ? () => void store.switchView(path, true) : undefined} />
        {/key}
      {:else}
        <div class="flex min-h-10 shrink-0 flex-wrap items-center gap-2 border-b px-3 py-1 text-xs" data-testid="file-path-header">
          <Breadcrumb {path} {cwd} {onFolder} />
          {#if md}
            <div class="flex rounded-md bg-secondary p-0.5" role="group" aria-label={t("files.panel.mdView")}>
              {#each mdModes as m (m)}
                <Button
                  size="sm"
                  variant="ghost"
                  aria-pressed={view === m}
                  class={`max-md:h-11 pointer-coarse:h-11 ${view === m ? "bg-card shadow-xs hover:bg-card" : ""}`}
                  onclick={() => (store.setSourceOnly(undefined), (mdView = m), saveMdView(m))}
                  data-testid={`md-view-${m}`}
                >
                  {m === "source" ? t("files.panel.source") : m === "preview" ? t("files.panel.preview") : t("files.panel.split")}
                </Button>
              {/each}
            </div>
          {/if}
          {#if html}{@render htmlToggle()}{/if}
          {#if mediaKind(path) === "svg"}
            <Button size="xs" variant="outline" disabled={isDirty(active)} onclick={() => void store.switchView(path, false)} class="max-md:h-11 pointer-coarse:h-11">
              {t("files.artifact.show")}
            </Button>
          {/if}
          {#if repo}
            <Button size="xs" variant="outline" aria-pressed={annotate} onclick={() => (annotate = !annotate)} class="max-md:h-11 pointer-coarse:h-11" data-testid="editor-annotate">
              {t("files.annotate.toggle")}
            </Button>
          {/if}
          {#if active.readOnly}
            <Badge variant="secondary" data-testid="editor-read-only">
              {t("files.readOnly")}
            </Badge>
          {:else}
            <Button size="xs" class="max-md:h-11 pointer-coarse:h-11" disabled={!isDirty(active) || !!active.conflict} onclick={() => void store.save(path)} data-testid="editor-save">
              {t("files.panel.save")}
            </Button>
          {/if}
          {@render place?.()}
        </div>
        {#if annotateNotice}
          <p class="border-b px-2 py-1 text-muted-foreground text-xs" role="status" data-testid="annotate-notice">
            {annotateNotice}
          </p>
        {/if}
        <div class="flex min-h-0 flex-1">
          <div class={`min-h-0 min-w-0 flex-1 flex-col ${view === "preview" || htmlPreview ? "hidden" : "flex"}`}>
            {#key path}
              <CodeEditor
                {store}
                {path}
                doc={active.draft}
                {viewRef}
                onSend={onSend && ((state) => onSend(selectionMention(state, path, cwd)))}
                readOnly={active.readOnly}
                onSelect={(s) => ((sel = s), (seq += 1))}
                onChange={(draft) => store.update(path, (t) => ({ ...pin(t), draft }))}
                goto={goto?.path === path ? goto : undefined}
                onGoto={store.clearGoto}
                onSave={() => void store.save(path)}
                blame={repo && onOpenCommit ? { entries: annotate && blame?.path === path ? blame.entries : null, onOpen: (hash) => onOpenCommit(repo, hash) } : undefined}
              />
            {/key}
          </div>
          {#if htmlPreview}{@render htmlFrame()}{/if}
          {#if md && view !== "source"}
            <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
            <div
              tabindex="0"
              aria-label={t("files.panel.mdPreview")}
              data-testid="md-preview"
              class={`min-h-0 min-w-0 flex-1 overflow-auto px-4 py-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${view === "split" ? "border-l" : ""}`}
            >
              <MessageResponse mode="static" tableMaxHeight={0} children={previewDoc} {...FILE_LINK_PROPS} />
            </div>
          {/if}
        </div>
        {#if gate.shown && sel && onSend}
          <SelectionMenu
            anchor={() => editorHeadRect(viewRef.current, sel!.head)}
            source={() => viewRef.current?.dom ?? null}
            onDismiss={gate.dismiss}
            actions={[
              { id: "add", label: t("common.selection.addToChat"), icon: addIcon, title: t("files.panel.sendSelectionTitle"), onSelect: send },
              { id: "quote", label: t("session.quote.button"), icon: quoteIcon, onSelect: quote },
            ]}
          />
        {/if}
      {/if}
    </div>
  {/if}
{/if}
