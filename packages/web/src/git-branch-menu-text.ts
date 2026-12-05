// Pure text helpers of the git menus and dialogs, shared by the React git-branch-menu.tsx (which still holds its own copies) and the Svelte port.
import { t } from "./i18n.ts";

/** "<text> of <repo>" while the repository is named (the Graph shows the repository selector), else the text. */
export const ofRepo = (text: string, repoName?: string) => (repoName ? t("sidebar.git.ofRepo", { text, repo: repoName }) : text);
/** Display form of an argv: arguments with spaces quoted. */
export const command = (argv: string[]) => `git ${argv.map((a) => (/[\s"']/.test(a) ? JSON.stringify(a) : a)).join(" ")}`;
