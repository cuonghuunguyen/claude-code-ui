// SVG helpers of React `streamdown` 2.7's mermaid block (Apache-2.0, Copyright Vercel, Inc.); see THIRD_PARTY_NOTICES.md.
import type { DiagramPlugin } from "@streamdown/mermaid";
import type { MermaidConfig } from "mermaid";

const SVG_TAG = /<svg\b[^>]*>/i;
const VIEWBOX = /\bviewBox=(['"])(.*?)\1/i;
const STYLE = /\sstyle=(['"])(.*?)\1/i;

/** Width and height from the viewBox of the first `<svg>`. */
export function svgSize(svg: string): { width: number; height: number } | null {
  const vb = svg.match(SVG_TAG)?.[0].match(VIEWBOX)?.[2];
  if (!vb) return null;
  const n = vb.trim().split(/[\s,]+/).map(Number.parseFloat);
  if (n.length < 4 || n.slice(0, 4).some(Number.isNaN)) return null;
  return n[2] > 0 && n[3] > 0 ? { width: n[2], height: n[3] } : null;
}

/** The `<svg>` sized to its viewBox in px (no max-width), so pan and zoom scale it from its natural size. */
export function fixedSize(svg: string): string {
  const open = svg.match(SVG_TAG)?.[0];
  const size = svgSize(svg);
  if (!open || !size) return svg;
  let tag = open.replace(/\swidth=(['"]).*?\1/gi, "").replace(/\sheight=(['"]).*?\1/gi, "");
  const own = `width:${size.width}px;height:${size.height}px;max-width:none;`;
  const style = tag.match(STYLE);
  if (style) {
    const rest = style[2].split(";").map((p) => p.trim()).filter(Boolean).filter((p) => !/^(?:max-)?width\s*:|^height\s*:/i.test(p)).join(";");
    tag = tag.replace(STYLE, ` style=${style[1]}${own}${rest ? `${rest};` : ""}${style[1]}`);
  } else tag = tag.replace(/^<svg/i, `<svg style="${own}"`);
  tag = tag.replace(/^<svg/i, `<svg width="${size.width}" height="${size.height}"`);
  return svg.replace(open, tag);
}

/** The `<svg>` re-serialized as XML (React Streamdown's download step): mermaid emits HTML (`<br>`) that an SVG file or image decoder rejects. */
export function cleanSvg(svg: string): string {
  if (typeof DOMParser === "undefined" || typeof XMLSerializer === "undefined") return svg;
  const el = new DOMParser().parseFromString(svg, "text/html").querySelector("svg");
  return el ? new XMLSerializer().serializeToString(el) : svg;
}

/** Renders `chart`; the error message on failure. */
export async function renderMermaid(plugin: DiagramPlugin, chart: string, config: MermaidConfig | undefined, fullscreen: boolean): Promise<{ ok: true; svg: string; size: ReturnType<typeof svgSize> } | { ok: false; error: string }> {
  try {
    const hash = [...chart].reduce((h, c) => ((h << 5) - h + c.charCodeAt(0)) | 0, 0);
    const id = `mermaid-${Math.abs(hash)}-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
    const { svg } = await plugin.getMermaid(config).render(id, chart);
    return { ok: true, svg: fullscreen ? svg : fixedSize(svg), size: svgSize(svg) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Failed to render Mermaid chart" };
  }
}

/** PNG of an SVG at 5x (React Streamdown's mermaid PNG download). */
export function svgToPng(svg: string): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = img.width * 5;
      c.height = img.height * 5;
      const ctx = c.getContext("2d");
      if (!ctx) return reject(new Error("Failed to create 2D canvas context for PNG export"));
      ctx.drawImage(img, 0, 0, c.width, c.height);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error("Failed to create PNG blob"))), "image/png");
    };
    img.onerror = () => reject(new Error("Failed to load SVG image"));
    img.src = "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(svg)));
  });
}
