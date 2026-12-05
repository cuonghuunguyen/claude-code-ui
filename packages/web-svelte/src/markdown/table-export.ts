// Table copy/download formats of React `streamdown` 2.7 (Apache-2.0, Copyright Vercel, Inc.); see THIRD_PARTY_NOTICES.md.
import type { Controls } from "./context";

export type TableData = { headers: string[]; rows: string[][] };

const cellText = (n: Node): string =>
  n.nodeType === Node.TEXT_NODE ? (n.textContent ?? "") : n.nodeType !== Node.ELEMENT_NODE ? "" : (n as Element).tagName === "BR" ? "\n" : Array.from(n.childNodes).map(cellText).join("");

export function tableData(table: HTMLTableElement): TableData {
  const headers = Array.from(table.querySelectorAll("thead th"), (th) => cellText(th).trim());
  const rows = Array.from(table.querySelectorAll("tbody tr"), (tr) => Array.from(tr.querySelectorAll("td"), (td) => cellText(td).trim()));
  return { headers, rows };
}

export const csvSeparator = (c: Controls): string => (typeof c === "object" && typeof c.table === "object" && typeof c.table.csvSeparator === "string" ? c.table.csvSeparator : ",");

export function toCsv({ headers, rows }: TableData, separator = ","): string {
  const sep = separator === "auto" ? (Intl.NumberFormat().format(1.1).includes(",") ? ";" : ",") : separator;
  const cell = (c: string) => ([...c].some((ch) => ch === sep || ch === '"' || ch === "\n" || ch === "\r") ? `"${c.replace(/"/g, '""')}"` : c);
  return [...(headers.length ? [headers.map(cell).join(sep)] : []), ...rows.map((r) => r.map(cell).join(sep))].join("\n");
}

export function toTsv({ headers, rows }: TableData): string {
  const cell = (c: string) => c.replace(/\t/g, "\\t").replace(/\n/g, "\\n").replace(/\r/g, "\\r");
  return [...(headers.length ? [headers.map(cell).join("\t")] : []), ...rows.map((r) => r.map(cell).join("\t"))].join("\n");
}

const mdCell = (c: string) => c.replace(/[\\|\n&<>]/g, (ch) => ({ "\\": "\\\\", "|": "\\|", "\n": "<br>", "&": "&amp;", "<": "&lt;", ">": "&gt;" })[ch]!);
export function toMarkdown({ headers, rows }: TableData): string {
  if (!headers.length) return "";
  const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
  return [line(headers.map(mdCell)), line(headers.map(() => "---")), ...rows.map((r) => line(r.length < headers.length ? headers.map((_, i) => (i < r.length ? mdCell(r[i]) : "")) : r.map(mdCell)))].join("\n");
}
