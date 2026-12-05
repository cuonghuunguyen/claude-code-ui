// State of the New project and Clone forms (React `useProjectForm`). It lives in the dialog (the URL field is above the Side chooser, the rest below the browser) and starts empty at every open.
import { untrack } from "svelte";
import { repoFolderName } from "@web/repo-name.ts";
import { t } from "@/lib/runes/i18n.svelte";
import type { CloneProgress, ProjectMode } from "./open-project.types.ts";

export type FormHandlers = {
  onCreate?: (a: { parent: string; name: string; gitInit: boolean; side?: string }) => Promise<unknown>;
  onClone?: (a: { parent: string; url: string; name: string; id: string; side?: string }, onProgress: (p: CloneProgress) => void) => Promise<unknown>;
  onCancelClone?: (a: { parent: string; id: string; side?: string }) => Promise<unknown>;
};
type Run = { id: string; parent: string; side?: string; progress?: CloneProgress; cancelling?: boolean };

export class ProjectFormState {
  urlRef = $state<HTMLInputElement | null>(null);
  nameRef = $state<HTMLInputElement | null>(null);
  #url = $state("");
  // The name follows the URL until the user types in it.
  #typedName = $state<string>();
  gitInit = $state(true);
  touched = $state({ url: false, name: false });
  run = $state<Run>();
  error = $state<string>();
  #mode: () => ProjectMode;
  #h: () => FormHandlers;

  constructor(mode: () => ProjectMode, open: () => boolean, h: () => FormHandlers) {
    this.#mode = mode;
    this.#h = h;
    $effect(() => {
      if (!open()) return;
      mode();
      untrack(() => {
        this.#url = "";
        this.#typedName = undefined;
        this.gitInit = true;
        this.touched = { url: false, name: false };
        this.error = undefined;
      });
    });
  }

  get running() {
    return !!this.run;
  }
  get url() {
    return this.#url;
  }
  set url(v: string) {
    this.#url = v;
    this.error = undefined;
  }
  get name() {
    return this.#typedName ?? (this.#mode() === "clone" ? repoFolderName(this.#url) : "");
  }
  set name(v: string) {
    this.#typedName = v;
    this.error = undefined;
  }
  touch = (k: "url" | "name") => (this.touched = { ...this.touched, [k]: true });

  submit = async (parent: string, side: string | undefined, sideLabel: string) => {
    this.error = undefined;
    this.touched = { url: true, name: true };
    const mode = this.#mode();
    const name = this.name;
    if (!name.trim() || (mode === "clone" && !this.#url.trim())) return;
    const at = side ? { side } : {};
    const h = this.#h();
    try {
      if (mode === "new") await h.onCreate?.({ parent, name: name.trim(), gitInit: this.gitInit, ...at });
      else {
        const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
        this.run = { id, parent, ...at };
        await h.onClone?.({ parent, url: this.#url.trim(), name: name.trim(), id, ...at }, (progress) => (this.run = this.run && { ...this.run, progress }));
      }
    } catch (e) {
      const err = e as Error & { code?: string };
      // The daemon of that Side is older than this one: nothing to fall back to.
      if (err.code === "cancelled") this.error = undefined;
      else this.error = err.code === "unknown_type" ? t("sidebar.op.updateSide", { side: sideLabel }) : err.message;
    }
    this.run = undefined;
  };
  cancel = () => {
    const run = this.run;
    if (!run || run.cancelling) return;
    this.run = { ...run, cancelling: true };
    void this.#h().onCancelClone?.({ parent: run.parent, id: run.id, ...(run.side && { side: run.side }) })?.catch(() => {});
  };
}
