// @module-tag user-visible
import { expect, it } from "vitest";
import { repoFolderName } from "./repo-name.ts";

it.each([
  ["https://github.com/o/repo.git", "repo"],
  ["https://github.com/o/repo", "repo"],
  ["https://github.com/o/repo/", "repo"],
  ["https://github.com/o/repo.git?x=1#frag", "repo"],
  ["git@github.com:o/repo.git", "repo"],
  ["git@host:repo", "repo"],
  ["ssh://git@host:2222/o/repo.git", "repo"],
  ["/srv/git/repo.git", "repo"],
  ["C:\\srv\\repo.git", "repo"],
  ["  https://github.com/o/my.repo.git  ", "my.repo"],
  ["https://github.com", ""],
  ["", ""],
])("%j -> %j", (url, name) => expect(repoFolderName(url)).toBe(name));
