// Codemod: React component tests (packages/web/src/**/*.test.tsx) -> Svelte component tests (packages/web-svelte/src/<area>/<name>.svelte.test.ts).
//
// Run from the repo root:
//   npx tsx scripts/codemods/react-test-to-svelte.ts [--ref <git ref>] [--only a.test.tsx,b.test.tsx] [--dry] [--report <file.md>]
//   --ref     where the React tests are read from (`git show <ref>:packages/web/src/<file>`), default HEAD; the React files may be gone from the work tree.
//   --only    convert only these files (paths relative to packages/web/src).
//   --dry     print what would be written, write nothing.
//   --report  write a Markdown table (file, area, React cases, already in Svelte, written, TODO count) to this path.
//
// What it does, mechanically:
// - Drops `react`, `react-dom/*` imports; `act`, `createRoot`, `Root`, `renderToStaticMarkup` come from `@/lib/test-root.svelte.ts` (same contract:
//   `createRoot(el).render(X, props)` mounts, a second render of the same component updates its props, `act(fn)` runs fn then flushes and settles).
// - `<X a={v} b {...p} />` -> `h(X, { a: v, b: true, ...p })`; as the argument of `root.render(...)` -> `root.render(X, { ... })`. `className` -> `class`,
//   `key` dropped. A text child -> `children: textSnippet(...)`, static HTML children -> `children: htmlSnippet("...")`.
// - Statement `await act(async () => expr)` / `act(() => expr)` -> `await expr; await settle();`.
// - `./x.tsx` imports: a PascalCase name -> the default import of the Svelte component of that kebab name under packages/web-svelte/src (App -> shell/app-root.svelte);
//   any other name -> the Svelte module that exports it, else a pure `@web/*.ts` that exports it. `./x.ts` -> `@web/x.ts` (`-react.ts`: per name, as for .tsx).
//   Module specifiers inside `vi.mock`, `import()` and `typeof import()` are mapped the same way.
// - Test cases whose name already exists in a Svelte test file are left out. Output: next to the Svelte component of the same name, else in src/<area>/;
//   when that test file already exists, `<name>.ported.svelte.test.ts` beside it.
// - What it cannot convert is marked `TODO(codemod): <reason>` (grep for it): React hooks in test wrappers, JSX of plain elements, unresolved imports.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, posix } from "node:path";
import { ts } from "ts-morph";

const ROOT = process.cwd();
const WEB = "packages/web/src";
const SV = "packages/web-svelte/src";
const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const REF = opt("--ref") ?? "HEAD";
const ONLY = opt("--only")?.split(",");
const DRY = args.includes("--dry");
const REPORT = opt("--report");

// ---------- indexes ----------
const walk = (dir: string, out: string[] = []): string[] => {
  for (const f of readdirSync(join(ROOT, dir))) {
    const p = posix.join(dir, f);
    if (statSync(join(ROOT, p)).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
};
const svFiles = walk(SV);
/** Svelte components by basename (without .svelte); several when the name repeats. */
const components = new Map<string, string[]>();
for (const f of svFiles.filter((f) => f.endsWith(".svelte"))) {
  const b = basename(f, ".svelte");
  components.set(b, [...(components.get(b) ?? []), f]);
}
const exportNames = (file: string, text: string): Set<string> => {
  const names = new Set<string>();
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  for (const s of sf.statements) {
    const mods = ts.canHaveModifiers(s) ? ts.getModifiers(s) : undefined;
    const exported = mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    if (exported && (ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s) || ts.isInterfaceDeclaration(s) || ts.isTypeAliasDeclaration(s) || ts.isEnumDeclaration(s)) && s.name) names.add(s.name.text);
    if (exported && ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name)) names.add(d.name.text);
    if (ts.isExportDeclaration(s) && s.exportClause && ts.isNamedExports(s.exportClause)) for (const e of s.exportClause.elements) names.add(e.name.text);
  }
  return names;
};
/** Exports of Svelte-side modules (.ts, .svelte.ts, `<script module>` of .svelte), tests excluded. */
const svExports = new Map<string, Set<string>>();
for (const f of svFiles) {
  if (/\.test\.ts$/.test(f) || f.endsWith("test-root.svelte.ts")) continue;
  if (f.endsWith(".ts")) svExports.set(f, exportNames(f, readFileSync(join(ROOT, f), "utf8")));
  else if (f.endsWith(".svelte")) {
    const m = /<script[^>]*\bmodule\b[^>]*>([^]*?)<\/script>/.exec(readFileSync(join(ROOT, f), "utf8"));
    if (m) svExports.set(f, exportNames(f + ".ts", m[1]!));
  }
}
/** Exports of pure React-side modules (`.ts`, not `-react.ts`) at REF. */
const gitShow = (path: string) => execFileSync("git", ["show", `${REF}:${path}`], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 << 20 });
const webList = execFileSync("git", ["ls-tree", "-r", "--name-only", REF, WEB + "/"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);
const webExports = new Map<string, Set<string>>();
// Only modules still in the work tree: the Svelte tests import them from there.
for (const f of webList.filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.endsWith("-react.ts") && !f.endsWith(".d.ts") && existsSync(join(ROOT, f)))) webExports.set(f, exportNames(f, gitShow(f)));

/** Test names of the Svelte tests that exist now: a React case of one of these names is already ported. */
const svTestNames = new Map<string, string>();
const testName = (call: ts.CallExpression): string | undefined => {
  const a = call.arguments[0];
  return a && (ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a)) ? norm(a.text) : undefined;
};
const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
const calleeName = (c: ts.CallExpression): string => {
  let e: ts.Expression = c.expression;
  if (ts.isCallExpression(e)) e = e.expression; // it.each(...)("name")
  const parts: string[] = [];
  while (ts.isPropertyAccessExpression(e)) (parts.unshift(e.name.text), (e = e.expression));
  if (ts.isIdentifier(e)) parts.unshift(e.text);
  return parts.join(".");
};
const isCase = (c: ts.CallExpression) => /^(it|test)(\.(only|skip|todo|fails|concurrent|each|skipIf\(.*\)|runIf\(.*\)))*$/.test(calleeName(c)) && !!testName(c);
for (const f of svFiles.filter((f) => f.endsWith(".test.ts"))) {
  const sf = ts.createSourceFile(f, readFileSync(join(ROOT, f), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n) && isCase(n)) svTestNames.set(testName(n)!, f);
    n.forEachChild(visit);
  };
  visit(sf);
}

// ---------- name and path mapping ----------
const kebab = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/([A-Z])([A-Z][a-z])/g, "$1-$2").toLowerCase();
const SPECIAL: Record<string, string> = { App: `${SV}/shell/app-root.svelte` };
/** The Svelte component of a React component name; `near` (an area dir) wins on a repeated basename. */
function componentFile(name: string, fromBase: string, near?: string): string | undefined {
  if (SPECIAL[name]) return SPECIAL[name];
  const pick = (b: string) => {
    const c = components.get(b);
    return c && (c.find((f) => near && f.startsWith(near)) ?? c[0]);
  };
  const k = kebab(name);
  const bySuffix = () => {
    const all = [...components.keys()].filter((b) => b.endsWith(`-${k}`));
    return all.length === 1 ? pick(all[0]!) : undefined;
  };
  return pick(k) ?? pick(`${fromBase}-${k}`) ?? bySuffix() ?? (mainComponent(fromBase) === name ? pick(fromBase) : undefined);
}
/** The component of `<base>.tsx` that `<base>.svelte` ports: the one exported component with no Svelte file of its own name. */
function mainComponent(base: string): string | undefined {
  const file = `${WEB}/${base}.tsx`;
  if (!webList.includes(file)) return undefined;
  const names = [...gitShow(file).matchAll(/^export (?:function|const) ([A-Z][a-z]\w*)/gm)].map((m) => m[1]!);
  const own = names.filter((n) => !components.has(kebab(n)) && !components.has(`${base}-${kebab(n)}`) && ![...components.keys()].some((b) => b.endsWith(`-${kebab(n)}`)));
  return own.length === 1 ? own[0] : undefined;
}
function exportFile(name: string, fromBase: string): { file: string; side: "sv" | "web" } | undefined {
  const order = (m: Map<string, Set<string>>) => [...m.entries()].filter(([, s]) => s.has(name)).map(([f]) => f).sort((a, b) => score(b) - score(a));
  const score = (f: string) => (basename(f).replace(/\.(svelte\.)?ts$|\.types\.ts$|\.svelte$/, "") === fromBase ? 2 : basename(f).startsWith(fromBase) ? 1 : 0);
  const sv = order(svExports)[0];
  if (sv) return { file: sv, side: "sv" };
  const web = order(webExports)[0];
  return web ? { file: web, side: "web" } : undefined;
}

type Ctx = {
  src: string; // React file path, repo-relative
  outDir: string; // output dir, repo-relative
  todos: string[];
  helpers: Set<string>;
  localNames: Set<string>;
  svelteComponents: Set<string>; // local names bound to Svelte components
  contextKeys: Set<string>; // local names bound to context keys of lib/context.ts
  rewritten: Set<string>; // React APIs imported that the transform rewrites (useState)
  svelteTypes: Set<string>; // types the output imports from "svelte" (ComponentProps)
};
const CONTEXT_FILE = `${SV}/lib/context.ts`;
/** Context keys whose value is a `Ref<T>` (a React value is wrapped in `constant()`). */
const REF_CONTEXTS = new Set([...readFileSync(join(ROOT, CONTEXT_FILE), "utf8").matchAll(/export const (\w+) = context<Ref</g)].map((m) => m[1]!));
/** The specifier the output file imports a repo-relative file with. */
function specFor(ctx: Ctx, file: string): string {
  if (file.startsWith(WEB + "/")) return "@web/" + file.slice(WEB.length + 1);
  if (dirname(file) === ctx.outDir) return "./" + basename(file);
  if (file.startsWith(SV + "/")) return "@/" + file.slice(SV.length + 1);
  const rel = posix.relative(ctx.outDir, file);
  return rel.startsWith(".") ? rel : "./" + rel;
}
/** The repo-relative file a React-side specifier points at, with its extension, or undefined for a package. */
function resolveWeb(ctx: Ctx, spec: string): string | undefined {
  let p: string;
  if (spec.startsWith("./") || spec.startsWith("../")) p = posix.normalize(posix.join(dirname(ctx.src), spec));
  else if (spec.startsWith("@/")) p = posix.join(WEB, spec.slice(2));
  else return undefined;
  if (/\.(tsx?|css|json|svg|png)$/.test(p)) return p;
  for (const ext of [".tsx", ".ts", "/index.ts", "/index.tsx"]) if (webList.includes(p + ext)) return p + ext;
  return p + ".ts";
}
/** A module specifier of `vi.mock`, `import()` or `typeof import()`: the Svelte or `@web` one. */
function mapSpec(ctx: Ctx, spec: string): string {
  const file = resolveWeb(ctx, spec);
  if (!file) return spec;
  if (file.endsWith(".tsx")) {
    const b = basename(file, ".tsx");
    const c = b === "App" ? SPECIAL.App : componentFile(b.replace(/(^|-)(\w)/g, (_, _d, x: string) => x.toUpperCase()), b);
    if (c) return specFor(ctx, c);
    const sv = svFiles.find((f) => [`${b}.svelte.ts`, `${b}.ts`].includes(basename(f)) && !f.endsWith(".test.ts"));
    if (sv) return specFor(ctx, sv);
    ctx.todos.push(`no Svelte module for ${spec}`);
    return spec;
  }
  if (file.endsWith("-react.ts")) {
    ctx.todos.push(`React-only module ${spec}`);
    return specFor(ctx, file);
  }
  return specFor(ctx, file);
}

// ---------- the transform ----------
const REACT_PKGS = new Set(["react", "react-dom", "react-dom/client", "react-dom/server", "react-dom/test-utils", "react/jsx-runtime"]);
const HELPERS_FROM_REACT = new Set(["act", "createRoot", "Root", "renderToStaticMarkup", "useRef", "createRef", "createElement"]);
/** React APIs the transform rewrites itself (a test wrapper's useState -> $state). */
const REWRITTEN_FROM_REACT = new Set(["useState"]);
const SVELTE_FROM_REACT: Record<string, string> = { ComponentProps: "ComponentProps", flushSync: "flushSync" };

function transformImport(ctx: Ctx, d: ts.ImportDeclaration, sf: ts.SourceFile): string {
  const spec = (d.moduleSpecifier as ts.StringLiteral).text;
  const clause = d.importClause;
  if (REACT_PKGS.has(spec)) {
    const out: string[] = [];
    const svelteNames: string[] = [];
    if (clause?.name) ctx.todos.push(`default import ${clause.name.text} of ${spec}`);
    const nb = clause?.namedBindings;
    if (nb && ts.isNamespaceImport(nb)) ctx.todos.push(`namespace import of ${spec}`);
    if (nb && ts.isNamedImports(nb))
      for (const e of nb.elements) {
        const name = (e.propertyName ?? e.name).text;
        if (HELPERS_FROM_REACT.has(name)) ctx.helpers.add(name === "Root" ? "type Root" : name);
        else if (REWRITTEN_FROM_REACT.has(name)) ctx.rewritten.add(name);
        else if (SVELTE_FROM_REACT[name]) svelteNames.push((e.isTypeOnly || name === "ComponentProps" ? "type " : "") + SVELTE_FROM_REACT[name]);
        else {
          ctx.todos.push(`React API ${name}`);
          out.push(`// TODO(codemod): React API \`${name}\` from "${spec}" has no Svelte equivalent here; rewrite the code that uses it.`);
        }
      }
    if (svelteNames.length) out.push(`import { ${svelteNames.join(", ")} } from "svelte";`);
    return out.join("\n");
  }
  const file = resolveWeb(ctx, spec);
  if (!file) return d.getText(sf);
  if (!clause) return `import "${mapSpec(ctx, spec)}";`; // side effect
  const typeOnly = clause.isTypeOnly;
  if (!file.endsWith(".tsx") && !file.endsWith("-react.ts") && file.startsWith(WEB + "/") && !existsSync(join(ROOT, file)) && /\.tsx?$/.test(file)) {
    ctx.todos.push(`${spec} is gone from packages/web/src`);
    return `// TODO(codemod): ${spec} is gone from packages/web/src; import its names from the Svelte side.\n// ${d.getText(sf)}`;
  }
  if (!file.endsWith(".tsx") && !file.endsWith("-react.ts")) {
    return d.getText(sf).replace(/(["'])[^"']+\1\s*;?\s*$/, `"${specFor(ctx, file)}";`);
  }
  // .tsx or -react.ts: per name
  const fromBase = basename(file).replace(/(-react)?\.tsx?$/, "");
  const byModule = new Map<string, string[]>();
  const out: string[] = [];
  const add = (mod: string, entry: string) => byModule.set(mod, [...(byModule.get(mod) ?? []), entry]);
  const nb = clause.namedBindings;
  if (clause.name) out.push(`// TODO(codemod): default import ${clause.name.text} of ${spec}`), ctx.todos.push(`default import of ${spec}`);
  if (nb && ts.isNamespaceImport(nb)) out.push(`// TODO(codemod): namespace import of ${spec}`), ctx.todos.push(`namespace import of ${spec}`);
  if (nb && ts.isNamedImports(nb))
    for (const e of nb.elements) {
      const name = (e.propertyName ?? e.name).text;
      const local = e.name.text;
      const isType = typeOnly || e.isTypeOnly;
      const comp = /^[A-Z]/.test(name) && !isType ? componentFile(name, fromBase) : undefined;
      if (comp) {
        out.push(`import ${local} from "${specFor(ctx, comp)}";`);
        ctx.svelteComponents.add(local);
        continue;
      }
      const ex = exportFile(name, fromBase);
      if (ex?.file === CONTEXT_FILE && !isType) ctx.contextKeys.add(local);
      if (ex) {
        add(specFor(ctx, ex.file), (isType && !typeOnly ? "type " : "") + (local === name ? name : `${name} as ${local}`));
        continue;
      }
      if (isType) {
        out.push(`// TODO(codemod): type ${name} of ${spec} not found on the Svelte side`);
        out.push(`type ${local} = any;`);
      } else {
        out.push(`// TODO(codemod): ${name} of ${spec} not found on the Svelte side`);
        out.push(`const ${local}: any = undefined;`);
      }
      ctx.todos.push(`${name} of ${spec} unresolved`);
    }
  for (const [mod, names] of byModule) out.push(`import ${typeOnly ? "type " : ""}{ ${names.join(", ")} } from "${mod}";`);
  return out.join("\n");
}

const isIntrinsic = (tag: string) => /^[a-z]/.test(tag) && !tag.includes(".");
const attrKey = (k: string) => (k === "className" ? "class" : /^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k));

function staticHtml(n: ts.JsxChild | ts.JsxElement | ts.JsxSelfClosingElement, sf: ts.SourceFile): string | undefined {
  if (ts.isJsxText(n)) return n.containsOnlyTriviaWhiteSpaces ? "" : n.text.replace(/\s*\n\s*/g, " ");
  if (ts.isJsxExpression(n)) {
    if (!n.expression) return "";
    if (ts.isStringLiteral(n.expression) || ts.isNoSubstitutionTemplateLiteral(n.expression)) return n.expression.text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    return undefined;
  }
  const open = ts.isJsxElement(n) ? n.openingElement : ts.isJsxSelfClosingElement(n) ? n : undefined;
  if (!open) return undefined;
  const tag = open.tagName.getText(sf);
  if (!isIntrinsic(tag)) return undefined;
  let attrs = "";
  for (const a of open.attributes.properties) {
    if (!ts.isJsxAttribute(a)) return undefined;
    const k = a.name.getText(sf) === "className" ? "class" : a.name.getText(sf);
    if (!a.initializer) attrs += ` ${k}`;
    else if (ts.isStringLiteral(a.initializer)) attrs += ` ${k}="${a.initializer.text.replace(/"/g, "&quot;")}"`;
    else if (a.initializer.expression && ts.isStringLiteral(a.initializer.expression)) attrs += ` ${k}="${a.initializer.expression.text.replace(/"/g, "&quot;")}"`;
    else return undefined;
  }
  if (ts.isJsxSelfClosingElement(n)) return `<${tag}${attrs}></${tag}>`;
  let inner = "";
  for (const c of (n as ts.JsxElement).children) {
    const s = staticHtml(c, sf);
    if (s === undefined) return undefined;
    inner += s;
  }
  return `<${tag}${attrs}>${inner}</${tag}>`;
}

function convert(ctx: Ctx, text: string): { out: string; cases: number; kept: number; skipped: { name: string; in: string }[] } {
  const sf = ts.createSourceFile(ctx.src, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  // Names declared at the top level of the file (a local `settle` wins over the helper).
  for (const s of sf.statements) {
    if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name)) ctx.localNames.add(d.name.text);
    if ((ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s)) && s.name) ctx.localNames.add(s.name.text);
  }
  // Every name declared anywhere (a local `h` makes the helper `hx`).
  const declared = new Set<string>();
  // Test wrappers: PascalCase functions returning JSX whose only hooks are useState/useRef. They become functions returning an element,
  // their useState a $state and the props that read it getters.
  const hosts = new Map<string, Set<string>>();
  const hostOf = new Map<ts.Node, Set<string>>();
  const scan = (n: ts.Node) => {
    if ((ts.isVariableDeclaration(n) || ts.isParameter(n) || ts.isFunctionDeclaration(n) || ts.isBindingElement(n)) && n.name && ts.isIdentifier(n.name)) declared.add(n.name.text);
    const fn = ts.isFunctionDeclaration(n) ? n : ts.isVariableDeclaration(n) && n.initializer && (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer)) ? n.initializer : undefined;
    const name = ts.isFunctionDeclaration(n) ? n.name?.text : ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) ? n.name.text : undefined;
    if (fn?.body && name && /^[A-Z]/.test(name)) {
      let hasJsx = false;
      let otherHooks = false;
      const state = new Set<string>();
      const look = (m: ts.Node) => {
        if (ts.isJsxElement(m) || ts.isJsxSelfClosingElement(m) || ts.isJsxFragment(m)) hasJsx = true;
        if (ts.isCallExpression(m) && ts.isIdentifier(m.expression) && /^use[A-Z]/.test(m.expression.text) && !["useState", "useRef"].includes(m.expression.text)) otherHooks = true;
        if (ts.isVariableDeclaration(m) && ts.isArrayBindingPattern(m.name) && m.initializer && ts.isCallExpression(m.initializer) && ts.isIdentifier(m.initializer.expression) && m.initializer.expression.text === "useState")
          for (const e of m.name.elements) if (ts.isBindingElement(e) && ts.isIdentifier(e.name)) state.add(e.name.text);
        m.forEachChild(look);
      };
      look(fn.body);
      if (hasJsx && !otherHooks) (hosts.set(name, state), hostOf.set(fn, state));
    }
    n.forEachChild(scan);
  };
  scan(sf);
  const H = ["h", "hx", "jsxEl"].find((x) => !declared.has(x))!;
  const stateOf = (n: ts.Node): Set<string> | undefined => {
    for (let p: ts.Node | undefined = n.parent; p; p = p.parent) if (hostOf.has(p)) return hostOf.get(p);
    return undefined;
  };
  const reads = (e: ts.Node, names: Set<string>): boolean => (ts.isIdentifier(e) && names.has(e.text)) || !!e.forEachChild((c) => (reads(c, names) ? true : undefined));
  let cases = 0;
  let kept = 0;
  const skipped: { name: string; in: string }[] = [];
  // A local `settle` (often `() => act(...)`) must not call itself: the helper is then `settleDom`.
  const settleCall = () => (ctx.localNames.has("settle") ? (ctx.helpers.add("settle as settleDom"), "settleDom()") : (ctx.helpers.add("settle"), "settle()"));
  const inAsync = (n: ts.Node): boolean => {
    for (let p = n.parent; p; p = p.parent)
      if (ts.isFunctionLike(p)) return !!(ts.canHaveModifiers(p) && ts.getModifiers(p)?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword));
    return true; // top-level await
  };

  const jsx = (n: ts.JsxElement | ts.JsxSelfClosingElement | ts.JsxFragment): { comp: string; props: string } | string => {
    if (ts.isJsxFragment(n)) {
      const kids = n.children.filter((c) => !(ts.isJsxText(c) && c.containsOnlyTriviaWhiteSpaces));
      if (kids.length === 0) return "null";
      if (kids.length === 1 && (ts.isJsxElement(kids[0]!) || ts.isJsxSelfClosingElement(kids[0]!))) return jsxExpr(kids[0]);
      ctx.todos.push("JSX fragment");
      return `undefined /* TODO(codemod): JSX fragment ${n.getText(sf).slice(0, 80).replace(/\*\//g, "")} */`;
    }
    const open = ts.isJsxElement(n) ? n.openingElement : n;
    const tag = open.tagName.getText(sf);
    if (isIntrinsic(tag)) {
      const html = staticHtml(n, sf);
      ctx.todos.push(`JSX of plain element <${tag}>`);
      if (html !== undefined) ctx.helpers.add("htmlSnippet");
      return html !== undefined ? `htmlSnippet(${JSON.stringify(html)}) /* TODO(codemod): JSX <${tag}> */` : `undefined /* TODO(codemod): JSX <${tag}> with dynamic content */`;
    }
    // <Ctx value={v}><X /></Ctx> (or Ctx.Provider): a test host that sets the context key, then renders X.
    const ctxName = tag.replace(/\.Provider$/, "");
    if (ctx.contextKeys.has(ctxName) && ts.isJsxElement(n)) {
      const kids = n.children.filter((c) => !(ts.isJsxText(c) && c.containsOnlyTriviaWhiteSpaces));
      const value = open.attributes.properties.find((a): a is ts.JsxAttribute => ts.isJsxAttribute(a) && a.name.getText(sf) === "value");
      const v = !value?.initializer ? "undefined" : ts.isStringLiteral(value.initializer) ? value.initializer.getText(sf) : value.initializer.expression ? emit(value.initializer.expression) : "undefined";
      if (kids.length === 1 && (ts.isJsxElement(kids[0]!) || ts.isJsxSelfClosingElement(kids[0]!))) {
        ctx.helpers.add("WithContext");
        if (REF_CONTEXTS.has(ctxName)) ctx.helpers.add("constant");
        ctx.svelteComponents.add("WithContext");
        return { comp: "WithContext", props: `{ setup: () => ${ctxName}.set(${REF_CONTEXTS.has(ctxName) ? `constant(${v})` : v}), child: ${jsxExpr(kids[0])} }` };
      }
    }
    const props: string[] = [];
    for (const a of open.attributes.properties) {
      if (ts.isJsxSpreadAttribute(a)) props.push(`...${emit(a.expression)}`);
      else {
        const k = a.name.getText(sf);
        if (k === "key") continue;
        if (k === "ref") ctx.todos.push("ref prop");
        const state = stateOf(n);
        if (!a.initializer) props.push(`${attrKey(k)}: true`);
        else if (ts.isStringLiteral(a.initializer)) props.push(`${attrKey(k)}: ${a.initializer.getText(sf)}`);
        else if (ts.isJsxExpression(a.initializer) && a.initializer.expression && state && reads(a.initializer.expression, state))
          props.push(`get ${attrKey(k)}() { return ${emit(a.initializer.expression)}; }`);
        else if (ts.isJsxExpression(a.initializer)) props.push(`${attrKey(k)}: ${a.initializer.expression ? emit(a.initializer.expression) : "undefined"}`);
        else props.push(`${attrKey(k)}: ${emit(a.initializer)}`); // JSX element as a value
      }
    }
    if (ts.isJsxElement(n)) {
      const kids = n.children.filter((c) => !(ts.isJsxText(c) && c.containsOnlyTriviaWhiteSpaces));
      if (kids.length === 1 && ts.isJsxExpression(kids[0]!) && kids[0].expression && !ts.isJsxElement(kids[0].expression)) {
        ctx.helpers.add("textSnippet");
        props.push(`children: textSnippet(${emit(kids[0].expression)})`);
      } else if (kids.length === 1 && ts.isJsxText(kids[0]!)) {
        ctx.helpers.add("textSnippet");
        props.push(`children: textSnippet(${JSON.stringify(kids[0].text.trim())})`);
      } else if (kids.length) {
        const html = kids.map((k) => staticHtml(k, sf)).every((s) => s !== undefined) ? kids.map((k) => staticHtml(k, sf)).join("") : undefined;
        if (html !== undefined) (ctx.helpers.add("htmlSnippet"), props.push(`children: htmlSnippet(${JSON.stringify(html)})`));
        else {
          ctx.todos.push(`JSX children of <${tag}>`);
          props.push(`/* TODO(codemod): children of <${tag}>: ${n.children.map((c) => c.getText(sf)).join("").trim().slice(0, 200).replace(/\*\//g, "")} */`);
        }
      }
    }
    const propsText = props.length ? `{ ${props.join(", ")} }` : "{}";
    if (hosts.has(tag)) return `${tag}(${propsText})`; // a converted test wrapper returns its element
    if (!ctx.svelteComponents.has(tag)) ctx.todos.push(`<${tag}> is not a Svelte component (React wrapper?)`);
    return { comp: tag + (ctx.svelteComponents.has(tag) ? "" : " /* TODO(codemod): React component */"), props: propsText };
  };
  const jsxExpr = (n: ts.JsxElement | ts.JsxSelfClosingElement | ts.JsxFragment) => {
    const r = jsx(n);
    if (typeof r === "string") return r;
    ctx.helpers.add(H === "h" ? "h" : `h as ${H}`);
    return `${H}(${r.comp}, ${r.props})`;
  };
  const isJsx = (n: ts.Node): n is ts.JsxElement | ts.JsxSelfClosingElement | ts.JsxFragment => ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n);
  const unparen = (e: ts.Expression): ts.Expression => (ts.isParenthesizedExpression(e) ? unparen(e.expression) : e);
  const isAct = (e: ts.Expression): e is ts.CallExpression => ts.isCallExpression(e) && ts.isIdentifier(e.expression) && e.expression.text === "act";
  const specArg = (n: ts.CallExpression) => {
    const c = calleeName(n);
    return (n.expression.kind === ts.SyntaxKind.ImportKeyword || /^vi\.(mock|doMock|unmock|doUnmock|importActual|importMock)$/.test(c)) && n.arguments[0] && ts.isStringLiteral(n.arguments[0]) ? n.arguments[0] : undefined;
  };

  function special(n: ts.Node): string | undefined {
    if (ts.isImportDeclaration(n)) return transformImport(ctx, n, sf);
    // const [a, setA] = useState<T>(init) in a test wrapper -> let a = $state<T>(init); const setA = ...
    if (ts.isVariableStatement(n) && n.declarationList.declarations.length === 1 && stateOf(n)) {
      const d = n.declarationList.declarations[0]!;
      const call = d.initializer && ts.isCallExpression(d.initializer) && ts.isIdentifier(d.initializer.expression) && d.initializer.expression.text === "useState" ? d.initializer : undefined;
      if (call && ts.isArrayBindingPattern(d.name)) {
        const [v, set] = d.name.elements.map((e) => (ts.isBindingElement(e) ? e.name.getText(sf) : undefined));
        const T = call.typeArguments?.[0]?.getText(sf);
        const arg = call.arguments[0];
        const init = !arg ? "" : ts.isArrowFunction(arg) || ts.isFunctionExpression(arg) ? `(${emit(arg)})()` : emit(arg);
        const ty = T ?? "any";
        return `let ${v} = $state${T ? `<${T}>` : ""}(${init});` + (set ? ` const ${set} = (next: ${ty} | ((prev: ${ty}) => ${ty})) => (${v} = typeof next === "function" ? (next as (prev: ${ty}) => ${ty})(${v}) : next);` : "");
      }
    }
    // `const { App } = await import("./App.tsx")`
    if (ts.isVariableStatement(n) && n.declarationList.declarations.length === 1) {
      const d = n.declarationList.declarations[0]!;
      const init = d.initializer && ts.isAwaitExpression(d.initializer) ? d.initializer.expression : undefined;
      const call = init && ts.isCallExpression(init) && init.expression.kind === ts.SyntaxKind.ImportKeyword ? init : undefined;
      const spec = call && ts.isStringLiteral(call.arguments[0]!) ? (call.arguments[0] as ts.StringLiteral).text : undefined;
      const file = spec ? resolveWeb(ctx, spec) : undefined;
      if (file?.endsWith(".tsx") && ts.isObjectBindingPattern(d.name)) {
        const fromBase = basename(file, ".tsx");
        const lines: string[] = [];
        for (const el of d.name.elements) {
          const name = (el.propertyName ?? el.name).getText(sf);
          const local = el.name.getText(sf);
          const comp = /^[A-Z]/.test(name) ? (fromBase === "App" && name === "App" ? SPECIAL.App : componentFile(name, fromBase)) : undefined;
          if (comp) {
            lines.push(`const { default: ${local} } = await import("${specFor(ctx, comp)}");`);
            ctx.svelteComponents.add(local);
            continue;
          }
          const ex = exportFile(name, fromBase);
          if (ex) lines.push(`const { ${name === local ? name : `${name}: ${local}`} } = await import("${specFor(ctx, ex.file)}");`);
          else (lines.push(`// TODO(codemod): ${name} of ${spec} not found on the Svelte side\nconst ${local}: any = undefined;`), ctx.todos.push(`${name} of ${spec} unresolved`));
        }
        return lines.join("\n");
      }
    }
    if (ts.isExpressionStatement(n)) {
      // statement-level act
      const e = unparen(n.expression);
      const call = ts.isAwaitExpression(e) && isAct(unparen(e.expression)) ? (unparen(e.expression) as ts.CallExpression) : isAct(e) ? e : undefined;
      const fn = call?.arguments[0];
      if (call && call.arguments.length === 1 && fn && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) && !ts.isBlock(fn.body) && inAsync(n)) {
        const isAsyncFn = fn.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword);
        let body = unparen(fn.body as ts.Expression);
        if (ts.isVoidExpression(body)) body = body.expression;
        const bodyText = emit(body);
        const needsAwait = isAsyncFn && !(ts.isCallExpression(body) && /\.(render|unmount|click|focus|blur|dispatchEvent)$/.test(body.expression.getText(sf)));
        const simple = ts.isCallExpression(body) || ts.isIdentifier(body) || ts.isPropertyAccessExpression(body) || ts.isAwaitExpression(body);
        const stmts = `${needsAwait ? (simple ? "await " : "await (") : ""}${bodyText}${needsAwait && !simple ? ")" : ""}; await ${settleCall()};`;
        return ts.isBlock(n.parent) || ts.isSourceFile(n.parent) || ts.isCaseClause(n.parent) || ts.isDefaultClause(n.parent) ? stmts : `{ ${stmts} }`;
      }
      if (call && call.arguments.length === 0 && ts.isAwaitExpression(e)) return `await ${settleCall()};`;
      // test cases already in Svelte
      if (ts.isCallExpression(e) && isCase(e)) {
        cases++;
        const name = testName(e)!;
        const where = svTestNames.get(name);
        if (where) {
          skipped.push({ name, in: where });
          return "";
        }
        kept++;
      }
      if (ts.isCallExpression(e) && /^describe/.test(calleeName(e))) {
        const body = emitNode(n);
        // describe that lost every case
        return /\b(it|test)(\.\w+)*\(/.test(body.slice(body.indexOf("=>"))) ? body : "";
      }
    }
    if (ts.isCallExpression(n)) {
      // root.render(<X ... />)
      if (ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === "render" && n.arguments.length === 1 && isJsx(unparen(n.arguments[0]!))) {
        const r = jsx(unparen(n.arguments[0]!) as ts.JsxElement);
        if (typeof r !== "string") return `${emit(n.expression)}(${r.comp}, ${r.props})`;
        return `${emit(n.expression)}(${r})`;
      }
      const lit = specArg(n);
      if (lit) {
        const rest = emitNode(n);
        return rest.replace(lit.getText(sf), JSON.stringify(mapSpec(ctx, lit.text)));
      }
    }
    if (ts.isLiteralTypeNode(n) && ts.isImportTypeNode(n.parent) && ts.isStringLiteral(n.literal)) return JSON.stringify(mapSpec(ctx, n.literal.text));
    if (isJsx(n)) return jsxExpr(n);
    // React element types -> the test element; props of a Svelte component -> ComponentProps.
    if (ts.isTypeReferenceNode(n) && /^(React\.)?(ReactNode|ReactElement)$|^JSX\.Element$/.test(n.typeName.getText(sf))) return (ctx.helpers.add("type Element as TestElement"), "TestElement");
    if (ts.isIndexedAccessTypeNode(n) && ts.isTypeReferenceNode(n.objectType) && n.objectType.typeName.getText(sf) === "Parameters" && n.indexType.getText(sf) === "0") {
      const arg = n.objectType.typeArguments?.[0];
      if (arg && ts.isTypeQueryNode(arg) && ctx.svelteComponents.has(arg.exprName.getText(sf))) return (ctx.svelteTypes.add("ComponentProps"), `ComponentProps<typeof ${arg.exprName.getText(sf)}>`);
    }
    // Svelte reserves `$` names in .svelte.ts files: `$` -> `byId`, `$$` -> `allById`, `$x` -> `x$`.
    if (ts.isIdentifier(n) && n.text.startsWith("$")) return n.text === "$" ? "byId" : n.text === "$$" ? "allById" : /^\$[A-Za-z_]/.test(n.text) ? n.text.slice(1) + "$" : "_" + n.text.slice(1);
    return undefined;
  }
  function emitNode(node: ts.Node): string {
    let out = "";
    let pos = node.getStart(sf);
    node.forEachChild((child) => {
      const s = child.getStart(sf);
      if (s < pos) return; // JSDoc and decorators already inside
      out += text.slice(pos, s) + emit(child);
      pos = child.getEnd();
    });
    return out + text.slice(pos, node.getEnd());
  }
  function emit(node: ts.Node): string {
    return special(node) ?? emitNode(node);
  }

  let body = "";
  let pos = 0;
  for (const s of sf.statements) {
    const start = s.getStart(sf);
    let lead = text.slice(pos, start);
    lead = lead.replace(/^\s*\/\/ @vitest-environment jsdom\n/m, "");
    const out = emit(s);
    body += out === "" ? lead.replace(/\n[ \t]*$/, "") : lead + out;
    pos = s.getEnd();
  }
  body += text.slice(pos);
  for (const name of ctx.rewritten)
    if (new RegExp(`\\b${name}\\(`).test(body)) {
      ctx.todos.push(`React API ${name}`);
      body = body.replace(/^(import )/m, `// TODO(codemod): React API \`${name}\` is used outside a test wrapper the codemod converts; rewrite that code.\n$1`);
    }
  // svelte types the transform introduced and the file does not import yet
  const missingTypes = [...ctx.svelteTypes].filter((t) => !new RegExp(`import[^;]*\\b${t}\\b[^;]*from "svelte"`).test(body));
  if (missingTypes.length) body = body.replace(/^(import )/m, `import type { ${missingTypes.join(", ")} } from "svelte";\n$1`);
  // helpers import after the leading comments
  const helpers = [...ctx.helpers].sort();
  if (helpers.length) {
    const line = `import { ${helpers.join(", ")} } from "@/lib/test-root.svelte.ts";\n`;
    const m = /^((?:\s*\/\/[^\n]*\n)*)/.exec(body)!;
    const firstImport = body.search(/^import /m);
    const at = firstImport >= 0 ? firstImport : m[0].length;
    body = body.slice(0, at) + line + body.slice(at);
  }
  return { out: body.replace(/\n{3,}/g, "\n\n"), cases, kept, skipped };
}

// ---------- main ----------
const reactTests = webList.filter((f) => f.endsWith(".test.tsx")).filter((f) => !ONLY || ONLY.includes(f.slice(WEB.length + 1)));
const rows: string[] = ["| file | area | React cases | already in Svelte | written | TODO | output |", "|---|---|---|---|---|---|---|"];
const skippedRows: string[] = [];
let total = { cases: 0, kept: 0 };
for (const f of reactTests) {
  const rel = f.slice(WEB.length + 1);
  const base = basename(rel, ".test.tsx");
  // The component of the file's name, else of its longest name prefix (tabs-bar-compact -> tabs-bar).
  const parts = base.split("-");
  let comp: string | undefined;
  for (let i = parts.length; i > 0 && !comp; i--) {
    const b = parts.slice(0, i).join("-");
    comp = componentFile(b.replace(/(^|-)(\w)/g, (_, _d, x: string) => x.toUpperCase()), b) ?? components.get(b)?.[0];
  }
  const dir = comp ? comp.slice(SV.length + 1).split("/")[0]! : "shell";
  const area = dir === "components" ? "shell" : dir; // shared components count as shell
  const outDir = comp ? dirname(comp) : posix.join(SV, "shell");
  const ctx: Ctx = { src: f, outDir, todos: [], helpers: new Set(), localNames: new Set(), svelteComponents: new Set(), contextKeys: new Set(), rewritten: new Set(), svelteTypes: new Set() };
  const { out, cases, kept, skipped } = convert(ctx, gitShow(f));
  total.cases += cases;
  total.kept += kept;
  for (const s of skipped) skippedRows.push(`| ${rel} | ${s.name} | ${s.in.slice(SV.length + 1)} |`);
  let outFile = posix.join(outDir, `${base}.svelte.test.ts`);
  if (existsSync(join(ROOT, outFile)) && !readFileSync(join(ROOT, outFile), "utf8").includes("scripts/codemods/react-test-to-svelte.ts")) outFile = posix.join(outDir, `${base}.ported.svelte.test.ts`);
  const write = kept > 0;
  rows.push(`| ${rel} | ${area} | ${cases} | ${cases - kept} | ${kept} | ${ctx.todos.length} | ${write ? outFile.slice(SV.length + 1) : "-"} |`);
  if (!write) continue;
  const header = `// Ported from packages/web/src/${rel} by scripts/codemods/react-test-to-svelte.ts.\n`;
  const content = out.replace(/^((?:\/\/ @module-tag[^\n]*\n)+)/, `$1${header}`);
  if (DRY) console.log(`--- ${outFile} (${kept}/${cases} cases, ${ctx.todos.length} TODO)`);
  else (mkdirSync(join(ROOT, outDir), { recursive: true }), writeFileSync(join(ROOT, outFile), content.startsWith("// @module-tag") ? content : header + content));
}
console.log(`React cases ${total.cases}, already in Svelte ${total.cases - total.kept}, written ${total.kept}`);
if (REPORT) writeFileSync(REPORT, `# Codemod run (ref ${REF})\n\n${rows.join("\n")}\n\n## Cases left out: a Svelte test of the same name exists\n\n| React file | case | Svelte test |\n|---|---|---|\n${skippedRows.join("\n")}\n`);
