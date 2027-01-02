// `npm run check:structure` (docs/testing.md › Structure check): fails on a new runtime import cycle and on growth of a source file over 800 lines.
// What exists today is recorded in structure-baseline.json. An entry that is no longer needed is ignored.
// An argument names another repository root to check (default: this one).
import { globSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseAst } from "vitest/node";

const MAX_LINES = 800;
const CODE = /\.(ts|tsx|js|mjs|svelte)$/;
const TESTS = /\.(test|spec)\.|\/(test|__tests__)\/|vitest\.setup|-test-(host|utils|inline|region|phrase)|\/test-(host|root)\.|-fake-daemon\.|\/fake-client\.|-harness\./;
const GENERATED_OR_I18N = /\.d\.ts$|\.gen\.|\/generated\/|\/i18n\/[a-z]{2}\//;

const root = resolve(process.argv[2] ?? fileURLToPath(new URL("..", import.meta.url)));
const baseline: { files: Record<string, number>; cycleImports: string[] } = JSON.parse(readFileSync(join(root, "scripts/structure-baseline.json"), "utf8"));

const sources = globSync("packages/*/src/**/*", { cwd: root })
  .map((f) => f.replaceAll("\\", "/"))
  .filter((f) => CODE.test(f) && !TESTS.test(f) && statSync(join(root, f)).isFile())
  .sort();
const known = new Set(sources);

/** A file's TypeScript: the file itself; for a Svelte component its `<script>` blocks and the `import()` calls of its markup. */
function scripts(file: string, text: string): string[] {
  if (!file.endsWith(".svelte")) return [text];
  const blocks: string[] = [];
  const markup = text.replace(/<!--[\s\S]*?-->|<(script|style)\b(?:[^>"']|"[^"]*"|'[^']*')*>([\s\S]*?)<\/\1>/g, (_, tag, body) => {
    if (tag === "script") blocks.push(body);
    return "";
  });
  return [...blocks, ...(markup.match(/\bimport\(\s*(["'])[^"'\n]+\1\s*\)/g) ?? [])];
}

/** Specifiers of the imports that exist at run time: no `import type`, no declaration with type-only specifiers. */
function runtimeImports(file: string, code: string): string[] {
  let program;
  try {
    // A component's script block is parsed as TypeScript.
    program = parseAst(code, { lang: file.endsWith(".tsx") ? "tsx" : "ts" });
  } catch (e) {
    throw new Error(`cannot parse ${file}: ${(e as Error).message}`);
  }
  const found: string[] = [];
  const visit = (node: any) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (typeof node?.type !== "string") return;
    const typeOnly =
      node.importKind === "type" ||
      node.exportKind === "type" ||
      (node.specifiers?.length > 0 && node.specifiers.every((s: any) => s.importKind === "type" || s.exportKind === "type"));
    if (/^(ImportDeclaration|ImportExpression|ExportNamedDeclaration|ExportAllDeclaration)$/.test(node.type) && !typeOnly && typeof node.source?.value === "string")
      found.push(node.source.value);
    Object.values(node).forEach(visit);
  };
  visit(program);
  return found;
}

/** The source file of the same `src` folder that `spec` names, if any. Packages and other folders are outside the check. */
function target(from: string, spec: string): string | undefined {
  const src = from.match(/^packages\/[^/]+\/src\//)![0];
  const base = spec.startsWith("@/") ? src + spec.slice(2) : spec.startsWith(".") ? join(dirname(from), spec).replaceAll("\\", "/") : undefined;
  if (!base?.startsWith(src)) return undefined;
  const stem = base.replace(/\.js$/, "");
  return [base, ...[".ts", ".tsx", ".svelte", ".svelte.ts", ".js", ".mjs", "/index.ts"].map((e) => stem + e)].find((f) => known.has(f));
}

const failures: string[] = [];
const graph = new Map<string, string[]>();
for (const file of sources) {
  const text = readFileSync(join(root, file), "utf8");
  const targets = scripts(file, text).flatMap((code) => runtimeImports(file, code)).flatMap((spec) => target(file, spec) ?? []);
  graph.set(file, [...new Set(targets)]);

  if (GENERATED_OR_I18N.test(file)) continue;
  const lines = text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
  const limit = baseline.files[file] ?? MAX_LINES;
  if (lines > limit) failures.push(`file too large: ${file}: ${lines} lines, limit ${limit}`);
}

/** Shortest import path from `from` to `to`. */
function path(from: string, to: string): string[] | undefined {
  const queue = [[from]];
  const seen = new Set([from]);
  for (const p of queue) {
    const last = p.at(-1)!;
    if (last === to) return p;
    for (const next of graph.get(last)!) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push([...p, next]);
    }
  }
  return undefined;
}

// Every import that lies on a cycle must be recorded: a new cycle has at least one import that is not.
const recorded = new Set(baseline.cycleImports);
/** Unrecorded imports on a cycle, each with the shortest cycle through it. */
const open = [...graph].flatMap(([from, targets]) =>
  targets.flatMap((to) => {
    const edge = `${from} -> ${to}`;
    const back = recorded.has(edge) ? undefined : path(to, from);
    return back ? [{ edge, from, cycle: [from, ...back] }] : [];
  }),
);
// One report per group of files that import each other: one new import can put many old ones on a cycle.
while (open.length > 0) {
  const { from } = open[0]!;
  const group = open.filter((o) => path(from, o.from) && path(o.from, from));
  open.splice(0, open.length, ...open.filter((o) => !group.includes(o)));
  // The new import lies on the most cycles: print the cycle of the import that does.
  const uses = (edge: string) => group.filter((o) => o.cycle.join(" -> ").includes(edge)).length;
  const worst = group.map((o) => ({ ...o, uses: uses(o.edge) })).sort((a, b) => b.uses - a.uses)[0]!;
  failures.push(`new import cycle: ${worst.cycle.join(" -> ")}\n  imports on a cycle and not recorded (${group.length}):\n${group.map((o) => `    "${o.edge}"`).join("\n")}`);
}

if (failures.length > 0) {
  console.error(`${failures.join("\n")}\n\nStructure check failed. See docs/testing.md › Structure check.`);
  process.exit(1);
}
console.log(`Structure check passed: ${sources.length} source files.`);
