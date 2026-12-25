import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type { DesignNode } from "../../../packages/shared/design/design.ts";
import { printed } from "../browser/chrome/print.ts";
import { drawingBytes } from "../designs/drawing-files.ts";
import { familiesFor, fontFaces } from "../designs/export/font-faces.ts";
import type { Block } from "./blocks.ts";

const PAGE = "document.html";
const FONTS = "inter emoji";
/** Chrome 159 took 7.1 GB to print one table of 40,000 rows, and 2.5 GB for the same rows in tables of 1,000. */
const ROWS_IN_ONE_TABLE = 1000;
const FAMILIES = familiesFor(FONTS, true);

const escaped = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const cssString = (text: string) => `"${[...text].map((char) => `\\${char.codePointAt(0)!.toString(16)} `).join("")}"`;

const styles = (title: string) => `
@page {
  size: letter; margin: 54pt;
  @bottom-left { content: ${cssString(`${title} · page `)} counter(page) " of " counter(pages); font-size: 8pt; }
}
* { box-sizing: border-box; }
html { font: 10.5pt/1.35 ${FAMILIES}; font-variant-ligatures: no-contextual; }
body { margin: 0; white-space: pre-line; overflow-wrap: anywhere; print-color-adjust: exact; }
h1, h2, h3 { margin: 0.6em 0 0.3em; break-after: avoid; }
h1 { font-size: 18pt; }
h2 { font-size: 14pt; }
h3 { font-size: 12pt; }
p { margin: 0 0 0.6em; }
.item { margin-bottom: 0.2em; padding-inline-start: 16pt; }
.marker { display: inline-block; min-width: 16pt; margin-inline-start: -16pt; }
hr { margin: 6pt 0; border: 0; border-top: 0.5pt solid #bfbfbf; }
.table { margin-bottom: 10.5pt; }
table { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: 9pt; }
tr { break-inside: avoid; border-bottom: 0.4pt solid #ccc; }
th, td { padding: 3pt; text-align: start; vertical-align: top; }
th { background: #ededed; }
`;

function tableOf(rows: readonly string[][]): string {
  const columns = Math.max(1, ...rows.map((row) => row.length));
  const rowOf = (row: readonly string[], tag: "th" | "td") => `<tr>${Array.from({ length: columns }, (_, nth) => `<${tag} dir="auto">${escaped(row[nth] ?? "")}</${tag}>`).join("")}</tr>`;
  const [head = [], ...body] = rows;
  const tables = Array.from({ length: Math.max(1, Math.ceil(body.length / ROWS_IN_ONE_TABLE)) }, (_, nth) => body.slice(nth * ROWS_IN_ONE_TABLE, (nth + 1) * ROWS_IN_ONE_TABLE));
  return `<div class="table">${tables.map((part) => `<table><thead>${rowOf(head, "th")}</thead><tbody>${part.map((row) => rowOf(row, "td")).join("")}</tbody></table>`).join("")}</div>`;
}

function elementOf(block: Block): string {
  switch (block.type) {
    case "heading": return `<h${block.level} dir="auto">${escaped(block.text)}</h${block.level}>`;
    case "paragraph": return `<p dir="auto">${escaped(block.text)}</p>`;
    case "item": return `<p class="item" dir="auto"><span class="marker">${escaped(block.marker)}</span>${escaped(block.text)}</p>`;
    case "rule": return "<hr>";
    case "table": return tableOf(block.rows);
  }
}

function pageOf(blocks: readonly Block[], title: string, fontCss: string): string {
  const body = blocks.map(elementOf).join("");
  const language = /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(body) ? ' lang="ja"' : "";
  return `<!doctype html><html${language}><head><meta charset="utf-8"><title>${escaped(title)}</title><style>${fontCss}${styles(title)}</style></head><body>${body}</body></html>`;
}

export async function printedPdf(blocks: readonly Block[], title: string, browser: string, parent: string): Promise<Buffer> {
  await mkdir(parent, { recursive: true, mode: 0o700 });
  const folder = await mkdtemp(join(parent, "print-"));
  try {
    const { css, files } = fontFaces([{ type: "text", fonts: FONTS } as DesignNode], () => undefined, (file) => basename(file));
    for (const file of files) await writeFile(join(folder, basename(file)), drawingBytes(file));
    const page = join(folder, PAGE);
    await writeFile(page, pageOf(blocks, title, css), { mode: 0o600 });
    const printing = printed(browser, page, folder, undefined);
    for (;;) {
      const step = await printing.next();
      if (step.done) return step.value;
    }
  } finally {
    await rm(folder, { recursive: true, force: true, maxRetries: 5 });
  }
}
