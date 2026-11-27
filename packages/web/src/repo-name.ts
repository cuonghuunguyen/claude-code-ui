/** The folder name a clone of `url` gets by default (git's own rule): the last path segment without `.git` and a trailing `/`; works for https, ssh and scp-like URLs. `""` when there is none. */
export function repoFolderName(url: string): string {
  let u = url.trim().replace(/[?#].*$/, "");
  u = u.replace(/[/\\]+$/, "");
  // scp-like `host:org/repo.git` or `host:repo`: the part after the last colon, when no scheme precedes.
  const scheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(u);
  if (!scheme) u = u.slice(u.lastIndexOf(":") + 1);
  const last = u.slice(Math.max(u.lastIndexOf("/"), u.lastIndexOf("\\")) + 1);
  const name = last.replace(/\.git$/i, "");
  // A bare host (`https://github.com`) has no repository name.
  return scheme && !/[/\\]/.test(u.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")) ? "" : name;
}
