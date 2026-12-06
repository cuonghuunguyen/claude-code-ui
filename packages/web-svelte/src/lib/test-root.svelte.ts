// Render helpers of the component tests ported from React by scripts/codemods/react-test-to-svelte.ts.
// `createRoot(el).render(X, props)` mounts a Svelte component inside a test host (tooltip provider); a second `render` of the same component updates its
// props in place (a rerender), of another one remounts. Props keep object identity (`toBe` on a passed object holds) and getters (a getter prop is reactive).
import { createRawSnippet, flushSync, mount, unmount, type Component, type Snippet } from "svelte";
import { vi } from "vitest";
import TestHost from "./test-host.svelte";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyComponent = Component<any>;
/** A component with its props: what a JSX element of the React test was. */
export type Element = { component: AnyComponent; props: Record<string, unknown> };

/** A component with its props, for a later `render` (the JSX element `<X {...props} />`). */
export const h = (component: AnyComponent, props: object = {}): Element => ({ component, props: props as Record<string, unknown> });
/** React's createElement for a test: children become a text snippet. */
export const createElement = (component: AnyComponent, props?: Record<string, unknown> | null, ...children: unknown[]): Element =>
  h(component, children.length ? { ...props, children: textSnippet(children.join("")) } : (props ?? {}));
/** A test host that sets context keys before `child` renders: `h(WithContext, { setup: () => Key.set(v), child: h(X, props) })`. */
export const WithContext = TestHost;
export { constant } from "./context.ts";

/** A mutable box (React's useRef/createRef in a test). */
export const useRef = <T>(current: T): { current: T } => ({ current });
export const createRef = <T>(): { current: T | null } => ({ current: null });

/** Lets pending promises, timers of 0 ms and the effects they start run, then flushes the DOM. Under fake timers: microtasks only. */
export const settle = async () => {
  for (let i = 0; i < 3; i++) {
    flushSync();
    if (vi.isFakeTimers()) for (let j = 0; j < 10; j++) await Promise.resolve();
    else await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
};

/** Runs `fn`, then flushes Svelte's effects: synchronously for a sync `fn`, after its promise and `settle()` for an async one. */
export function act<T>(fn?: () => T): Promise<Awaited<T>> {
  const r = fn?.();
  if (r instanceof Promise) {
    const p = r as unknown as Promise<Awaited<T>>;
    return p.then(async (v): Promise<Awaited<T>> => {
      await settle();
      return v;
    });
  }
  flushSync();
  return settle().then(() => r as Awaited<T>);
}

/** Props read through a proxy over a replaceable record: a rerender replaces the record, getters of the record stay live. */
function reactiveProps(initial: Record<string, unknown>) {
  let rec = $state.raw(initial);
  const copyWith = (k: string | symbol, d?: PropertyDescriptor) => {
    const next = Object.defineProperties({}, Object.getOwnPropertyDescriptors(rec));
    if (d) Object.defineProperty(next, k, d);
    else delete (next as Record<string | symbol, unknown>)[k];
    return next;
  };
  const props = new Proxy({} as Record<string | symbol, unknown>, {
    get: (_, k) => (rec as Record<string | symbol, unknown>)[k],
    set: (_, k, v) => {
      const d = Object.getOwnPropertyDescriptor(rec, k);
      if (d?.set) d.set(v);
      else rec = copyWith(k, { value: v, enumerable: true, configurable: true, writable: true });
      return true;
    },
    has: (_, k) => k in rec,
    ownKeys: () => Reflect.ownKeys(rec),
    getOwnPropertyDescriptor: (_, k) => {
      const d = Object.getOwnPropertyDescriptor(rec, k);
      return d && { ...d, configurable: true };
    },
    deleteProperty: (_, k) => ((rec = copyWith(k)), true),
  });
  return { props, replace: (next: Record<string, unknown>) => void (rec = next) };
}

export type Root = {
  render(component: AnyComponent | Element | null | undefined, props?: object): void;
  unmount(): void;
};

/** A React-root-like mount point: `render` mounts or rerenders, `unmount` tears down. */
export function createRoot(container: globalThis.Element): Root {
  let current: { component: AnyComponent; app: Record<string, unknown>; replace: (p: Record<string, unknown>) => void } | undefined;
  const stop = () => {
    if (!current) return;
    const app = current.app;
    current = undefined;
    void unmount(app);
    flushSync();
  };
  return {
    render(c, props) {
      const el: Element | null = c == null ? null : "component" in c ? (c as Element) : { component: c as AnyComponent, props: (props ?? {}) as Record<string, unknown> };
      if (!el) return stop();
      if (current?.component === el.component) {
        current.replace({ child: el });
        flushSync();
        return;
      }
      stop();
      const r = reactiveProps({ child: el });
      const app = mount(TestHost, { target: container, props: r.props as never });
      current = { component: el.component, app, replace: r.replace };
      flushSync();
    },
    unmount: stop,
  };
}

/** Mounts `el` into the document and returns its HTML (react-dom/server's renderToStaticMarkup for a test). */
export function renderToStaticMarkup(el: Element | AnyComponent, props?: object): string {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  root.render(el, props);
  const html = host.innerHTML.replace(/<!--[^]*?-->/g, "");
  root.unmount();
  host.remove();
  return html;
}

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** A snippet of plain text (a JSX text child). Raw snippets need one root element: a `<span>`. */
export const textSnippet = (text: unknown): Snippet => createRawSnippet(() => ({ render: () => `<span>${escape(String(text ?? ""))}</span>` }));
/** A snippet of static HTML (JSX children of plain elements). Several roots get a `<div>` around them. */
export const htmlSnippet = (html: string): Snippet => createRawSnippet(() => ({ render: () => (/^<([a-z][\w-]*)[^]*<\/\1>$|^<[^>]+\/>$/.test(html.trim()) ? html : `<div>${html}</div>`) }));

/** Text without any whitespace: Svelte templates put whitespace between elements where React JSX put none. Compare both sides with it. */
export const squash = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, "");
/** Text with whitespace runs collapsed to one space and trimmed. */
export const collapse = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
