// Replaces useBranchHost (git-branch-menu.tsx): the dialogs' state and the runners of the branch actions, shared by the context menu and the branch popup.
// Render `<BranchDialogs {host} />` (git-branch-menu-dialogs.svelte) once.
import type { GitBranchInfo, GitCommitMenu } from "@claude-ui/protocol";
import type { RequestError } from "@web/client.ts";
import { name, ofRepo, type Kind } from "@web/git-branch-model.ts";
import type { OpReply } from "@web/git-remote-ops.ts";
import type { RemoteRequest } from "@web/git-requests.ts";
import { t } from "@/lib/runes/i18n.svelte";
import type { Client, Done, OnRun } from "./git-branch-menu.types";

export type HostProps = { client: Client; cwd: string; exact?: boolean; repoName?: string; busy: boolean; onRun: OnRun };
/** A checkout or create the daemon refused with `local_changes`: Smart checkout resends it with `smart`. */
export type Smart = { msg: Extract<RemoteRequest, { smart?: boolean }>; done: Done; running: string; target: string; message: string };

export class BranchHost {
  dialog = $state.raw<{ kind: Kind; info: GitBranchInfo }>();
  fresh = $state.raw<{ at?: string; label?: string }>();
  smart = $state.raw<Smart>();
  resetTarget = $state.raw<GitCommitMenu>();
  rewordTarget = $state.raw<GitCommitMenu>();
  tagTarget = $state.raw<{ hash: string }>();
  removeTagTarget = $state.raw<{ name: string }>();
  /** Props are read through a getter, so a changing `busy` or `cwd` is seen by the arrow functions below. */
  readonly #props: () => HostProps;
  constructor(props: () => HostProps) {
    this.#props = props;
  }
  get props() {
    return this.#props();
  }
  get busy() {
    return this.props.busy;
  }
  get #ex() {
    return this.props.exact ? { exact: true as const } : {};
  }
  #of = (text: string) => ofRepo(text, this.props.repoName);
  #stopped = (r: OpReply) => !!r.written?.operation;
  /** Checkout and create run at once; a `local_changes` refusal opens the Smart checkout dialog instead of a result line. */
  send = (msg: Extract<RemoteRequest, { smart?: boolean }>, done: Done, running: string, target: string) =>
    this.props.onRun(msg, done, running, (e: RequestError) => e.code === "local_changes" && ((this.smart = { msg, done, running, target, message: e.message }), true));
  /** `smart`: carry the local changes at once (the palette's Smart checkout), no refusal first. */
  checkout = (ref: string, smart?: boolean) => {
    const x = name(ref);
    const { cwd } = this.props;
    this.send(
      { type: "git.checkout", cwd, ...this.#ex, ref, ...(smart && { smart: true }) },
      (r) => this.#of(t(this.#stopped(r) ? "sidebar.git.checkedOutStopped" : "sidebar.git.checkedOut", { target: x })),
      t("sidebar.git.checkingOut", { target: this.#of(x) }),
      x,
    );
  };
  /** The New branch dialog's confirm. */
  create = (n: string, co: boolean) => {
    const at = this.fresh?.at;
    this.fresh = undefined;
    const { cwd } = this.props;
    this.send(
      { type: "git.branchCreate", cwd, ...this.#ex, name: n, ...(at && { at }), checkout: co },
      (r) => this.#of(t(co ? (this.#stopped(r) ? "sidebar.git.checkedOutStopped" : "sidebar.git.createdCheckedOut") : "sidebar.git.created", { target: n })),
      t("sidebar.git.creating", { target: this.#of(n) }),
      n,
    );
  };
  /** The Smart checkout dialog's confirm. */
  confirmSmart = () => {
    const s = this.smart;
    this.smart = undefined;
    if (s) this.props.onRun({ ...s.msg, smart: true }, s.done, s.running);
  };
  pick = (kind: Kind, info: GitBranchInfo) => void (this.dialog = { kind, info });
  newBranch = (at?: string, label?: string) => void (this.fresh = { at, label });
  reset = (m: GitCommitMenu | undefined) => void (this.resetTarget = m);
  reword = (m: GitCommitMenu | undefined) => void (this.rewordTarget = m);
  newTag = (hash: string) => void (this.tagTarget = { hash });
  removeTag = (name: string) => void (this.removeTagTarget = { name });
}

export const branchHost = (props: () => HostProps) => new BranchHost(props);
