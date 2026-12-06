<script lang="ts" module>
  // Drop-in for @lucide/svelte's Icon.svelte and buildLucideIconNode (v1.49.0; ISC License, Copyright (c) 2026 Lucide Icons and Contributors; the
  // package's LICENSE ships in THIRD_PARTY_LICENSES.txt with the icons). The vite plugin in lucide-icon-plugin.ts points every icon at this file.
  // Same props, same <svg> attributes and children; the children are one static markup string per icon, not an {#each} of spread
  // <svelte:element>s: per icon that saved 2 anchor nodes and a spread-attribute effect per child, and the attribute build on every mount.
  // No `setLucideProps` context: the app sets none, so its defaults are the constants below.
  import type { Snippet } from "svelte";

  type IconNode = [tag: string, attrs: Record<string, string | number>][];
  type IconData = { name?: string; node: IconNode; aliases?: string[]; size?: number; width?: number; height?: number };

  const esc = (v: unknown) => String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const cache = [new WeakMap<IconNode, string>(), new WeakMap<IconNode, string>()];
  /** The <svg>'s children as markup, once per icon (and per `nonScalingStroke`). */
  function inner(node: IconNode, nonScaling: boolean): string {
    const c = cache[+nonScaling]!;
    let s = c.get(node);
    if (s === undefined) {
      s = node.map(([tag, attrs]) => `<${tag}${Object.entries(nonScaling ? { "vector-effect": "non-scaling-stroke", ...attrs } : attrs).map(([k, v]) => ` ${k}="${esc(v)}"`).join("")}></${tag}>`).join("");
      c.set(node, s);
    }
    return s;
  }
  const mergeClasses = (...classes: (string | undefined)[]) => classes.filter((c, i, a) => !!c && c.trim() !== "" && a.indexOf(c) === i).join(" ").trim();
  const DEFAULTS = { xmlns: "http://www.w3.org/2000/svg", width: 24, height: 24, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round" };
  const hasA11yProp = (props: Record<string, unknown>) => Object.keys(props).some((p) => p.startsWith("aria-") || p === "role" || p === "title");
</script>

<script lang="ts">
  type Props = {
    color?: string;
    size?: number | string;
    width?: number | string;
    height?: number | string;
    strokeWidth?: number | string;
    absoluteStrokeWidth?: boolean;
    nonScalingStroke?: boolean;
    iconNode?: IconNode;
    icon?: IconData;
    class?: unknown;
    children?: Snippet;
    [k: string]: unknown;
  };
  const {
    color = "currentColor",
    size = 24,
    width = size,
    height = size,
    strokeWidth = 2,
    absoluteStrokeWidth = false,
    nonScalingStroke = false,
    iconNode = [],
    icon = { node: iconNode, aliases: [], size: 24 },
    class: propsClass,
    children,
    ...props
  }: Props = $props();

  // buildLucideIconNode(icon, { color, width, height, strokeWidth, absoluteStrokeWidth, nonScalingStroke, className, hasA11yProp, attributes: props }), attribute order kept.
  const attributes = $derived.by(() => {
    const iconClasses = [...(icon.name ? [`lucide-${icon.name}`] : []), ...(icon.aliases?.filter((a) => typeof a === "string" && a.trim() !== "").map((a) => `lucide-${a}`) ?? [])];
    const className = mergeClasses("lucide", ...iconClasses, "lucide-icon");
    const a: Record<string, unknown> = { ...DEFAULTS };
    if (color) a.stroke = color;
    if (width !== null && width !== undefined) a.width = width;
    if (height !== null && height !== undefined) a.height = height;
    a["stroke-width"] = absoluteStrokeWidth ? (Number(strokeWidth ?? 2) * Number(icon.size ?? icon.width ?? 24)) / Number(width ?? 24) : (strokeWidth ?? 2);
    a.class = className;
    a.viewBox = `0 0 ${icon.size ?? icon.width ?? 24} ${icon.size ?? icon.height ?? 24}`;
    if (!(children || hasA11yProp(props))) a["aria-hidden"] = "true";
    Object.assign(a, props);
    return { ...a, class: [...String(a.class ?? "").split(" "), propsClass] };
  });
</script>

<svg {...attributes}>{@html inner(icon.node, nonScalingStroke)}{@render children?.()}</svg>
