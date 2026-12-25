// A document's text as plain blocks every file format can lay out: headings, paragraphs, list items and tables.
import { parseSheet, type DocumentKind } from "../../../packages/shared/documents.ts";
import { decodeEntities } from "../page-reader.ts";

export type Block =
  | { type: "heading"; level: 1 | 2 | 3; text: string }
  | { type: "paragraph"; text: string }
  | { type: "item"; text: string; marker: string }
  | { type: "table"; rows: string[][] }
  | { type: "rule" };

const inline = (text: string) => text
  .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
  .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)")
  .replace(/(\*\*|__)(.+?)\1/g, "$2")
  .replace(/(^|\W)[*_](\S.*?\S|\S)[*_](?=\W|$)/g, "$1$2")
  .replace(/`([^`]+)`/g, "$1")
  .replace(/~~(.+?)~~/g, "$1")
  .trim();

const tableRow = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => inline(cell));
const isDivider = (line: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);

export function markdownBlocks(markdown: string): Block[] {
  const blocks: Block[] = [];
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  let paragraph: string[] = [];
  const flush = () => { if (paragraph.length) blocks.push({ type: "paragraph", text: inline(paragraph.join(" ")) }); paragraph = []; };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^\s*(```|~~~)/.test(line)) {
      flush();
      const code: string[] = [];
      for (i++; i < lines.length && !/^\s*(```|~~~)/.test(lines[i]!); i++) code.push(lines[i]!);
      for (const row of code) blocks.push({ type: "paragraph", text: row });
      continue;
    }
    if (!line.trim()) { flush(); continue; }
    const heading = /^\s{0,3}(#{1,6})\s+(.*)$/.exec(line);
    if (heading) { flush(); blocks.push({ type: "heading", level: Math.min(3, heading[1]!.length) as 1 | 2 | 3, text: inline(heading[2]!.replace(/#+\s*$/, "")) }); continue; }
    if (/^\s*([-*_])\s*(\1\s*){2,}$/.test(line)) { flush(); blocks.push({ type: "rule" }); continue; }
    if (line.trim().startsWith("|") && i + 1 < lines.length && isDivider(lines[i + 1]!)) {
      flush();
      const rows = [tableRow(line)];
      for (i += 2; i < lines.length && lines[i]!.trim().startsWith("|"); i++) rows.push(tableRow(lines[i]!));
      i--;
      blocks.push({ type: "table", rows });
      continue;
    }
    const item = /^\s*([-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (item) { flush(); blocks.push({ type: "item", marker: /\d/.test(item[1]!) ? item[1]! : "•", text: inline(item[2]!.replace(/^\[[ xX]\]\s*/, "")) }); continue; }
    paragraph.push(line.replace(/^\s*>\s?/, ""));
  }
  flush();
  return blocks;
}

function htmlText(html: string): string {
  const text = html
    .replace(/<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, level, text) => `\n\n${"#".repeat(Number(level))} ${text}\n\n`)
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<(br|\/p|\/div|\/tr|\/h\d)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "");
  return decodeEntities(text);
}

const HTML_MAX_COLSPAN = 1_000;

const cellText = (html: string) => htmlText(html.replace(/<(?!\/?(?:br|p|div)\b)[^>]+>/gi, "")).replace(/\s+/g, " ").trim();

const spanOf = (attributes: string, name: "rowspan" | "colspan") => Number(new RegExp(`\\b${name}\\s*=\\s*["']?\\s*(\\d+)`, "i").exec(attributes)?.[1] ?? 1);

function tableRows(html: string): string[][] {
  const written = [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)(?=<\/tr>|<tr\b|<\/table>)/gi)]
    .map(([, row]) => [...row!.matchAll(/<t[hd]\b([^>]*)>([\s\S]*?)(?=<\/t[hd]>|<t[hd]\b|$)/gi)]);
  const grid: string[][] = written.map(() => []);
  written.forEach((cells, top) => {
    let left = 0;
    for (const [, attributes, cell] of cells) {
      while (grid[top]![left] !== undefined) left++;
      const width = Math.min(spanOf(attributes!, "colspan") || 1, HTML_MAX_COLSPAN);
      const covered = grid.slice(top, top + (spanOf(attributes!, "rowspan") || grid.length));
      for (const row of covered) for (let at = left; at < left + width; at++) row[at] ??= "";
      grid[top]![left] = cellText(cell!);
      left += width;
    }
  });
  return grid.filter((row) => row.length).map((row) => Array.from(row, (cell) => cell ?? ""));
}

function htmlTable(html: string): Block[] {
  const caption = /<caption\b[^>]*>([\s\S]*?)<\/caption>/i.exec(html);
  const rows = tableRows(html);
  return [...(caption ? [{ type: "paragraph" as const, text: cellText(caption[1]!) }] : []), ...(rows.length ? [{ type: "table" as const, rows }] : [])];
}

const htmlBlocks = (html: string): Block[] => html.replace(/<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1\s*>/gi, "").split(/(<table\b[\s\S]*?<\/table>)/i)
  .flatMap((part) => (/^<table\b/i.test(part) ? htmlTable(part) : markdownBlocks(htmlText(part))));

export function documentBlocks(kind: DocumentKind, title: string, content: string): Block[] {
  const body = kind === "sheet" ? [{ type: "table", rows: parseSheet(content) } as Block] : kind === "html" ? htmlBlocks(content) : markdownBlocks(content);
  return body[0]?.type === "heading" && body[0].text === title ? body : [{ type: "heading", level: 1, text: title }, ...body];
}

/** The first table in a document, for a spreadsheet: a sheet's own rows, or a table in the text. */
export function documentTable(kind: DocumentKind, content: string): string[][] | null {
  if (kind === "sheet") return parseSheet(content);
  const table = documentBlocks(kind, "", content).find((block) => block.type === "table");
  return table && table.type === "table" ? table.rows : null;
}
