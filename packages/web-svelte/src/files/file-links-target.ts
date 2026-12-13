import { CwdContext, FileBaseContext, FileLinkContext } from "@/lib/context";

/** React `useTarget`: the opener and where relative references resolve; read at component init, the values follow the cwd. */
export function target() {
  const open = FileLinkContext.get();
  const cwd = CwdContext.get();
  const b = FileBaseContext.get();
  return {
    open,
    get base() {
      return b?.base ?? cwd.current;
    },
    get root() {
      return b?.root ?? cwd.current;
    },
  };
}

export const refClass = "cursor-pointer text-left underline decoration-dotted underline-offset-2 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring";
