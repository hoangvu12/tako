import { posix } from "node:path";
import { parentPort, workerData } from "node:worker_threads";

import { readZipDirectory, readZipMember, type ZipMember } from "./zip-archive.ts";

export type OfficeTextReply = { text: string } | { error: "large" | "corrupt" };

const MEMBER_MAX_BYTES = 32 * 1024 * 1024;
const ZIP_MAX_ENTRIES = 5_000;
const SHEET_MAX_ROWS = 5_000;
const TEXT_MAX_CHARS = 16 * 1024 * 1024;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function decodeXml(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] !== "#") return ENTITIES[code] ?? whole;
    const point = code[1] === "x" || code[1] === "X" ? Number.parseInt(code.slice(2), 16) : Number.parseInt(code.slice(1), 10);
    return Number.isFinite(point) && point >= 0 && point <= 0x10ffff ? String.fromCodePoint(point) : whole;
  });
}

class TooMuchText extends Error {}
let room = TEXT_MAX_CHARS;
function takeRoom(chars: number): void {
  room -= chars;
  if (room < 0) throw new TooMuchText();
}

const tidy = (text: string): string => text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

/** Word and PowerPoint: text runs, with paragraph, line break, tab and table-cell edges kept. */
function runsText(xml: string, prefix: "w" | "a"): string {
  const pattern = new RegExp(`<${prefix}:t(?:\\s[^>]*)?>([^<]*)</${prefix}:t>|<${prefix}:tab\\b[^>]*/>|<${prefix}:(?:br|cr)\\b[^>]*/>|</${prefix}:p>|</w:tc>`, "g");
  const tabStops = prefix === "w" ? /<w:tabs(?:\s(?:[^>]*[^/>])?)?>[\s\S]*?<\/w:tabs\s*>/g : /<a:tabLst(?:\s(?:[^>]*[^/>])?)?>[\s\S]*?<\/a:tabLst\s*>/g;
  let out = "";
  for (const match of xml.replace(tabStops, "").matchAll(pattern)) {
    takeRoom(match[1]?.length ?? 1);
    if (match[1] !== undefined) out += decodeXml(match[1]);
    else if (match[0].startsWith(`<${prefix}:tab`) || match[0] === "</w:tc>") out += "\t";
    else out += "\n";
  }
  return out;
}

function openDocumentText(xml: string): string {
  const body = xml.replace(/<text:s\b[^>]*\/>/g, " ").replace(/<text:tab\b[^>]*\/>/g, "\t").replace(/<text:line-break\b[^>]*\/>/g, "\n")
    .replace(/<\/table:table-cell>/g, "\t").replace(/<\/(?:text:p|text:h|table:table-row)>/g, "\n").replace(/<[^>]+>/g, "");
  takeRoom(body.length);
  return decodeXml(body);
}

const inlineText = (xml: string): string => decodeXml([...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((t) => t[1]).join(""));

function columnIndex(ref: string): number {
  let index = 0;
  for (const letter of ref.replace(/\d+$/, "").toUpperCase()) index = index * 26 + (letter.charCodeAt(0) - 64);
  return Math.max(0, index - 1);
}

/** Some programs write Excel's own elements with a prefix, `<x:row>` for `<row>`. */
const withoutPrefixes = (xml: string): string => xml.replace(/<(\/?)\w+:/g, "<$1");

function sharedTexts(xml: string): string[] {
  const texts: string[] = [];
  for (const item of withoutPrefixes(xml).matchAll(/<si\s*\/>|<si>([\s\S]*?)<\/si>/g)) texts.push(inlineText(item[1] ?? ""));
  return texts;
}

function sheetText(xml: string, shared: string[]): string {
  const rows: string[] = [];
  for (const row of withoutPrefixes(xml).matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    if (rows.length >= SHEET_MAX_ROWS) break;
    const cells: string[] = [];
    let next = 0;
    for (const cell of row[1]!.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attributes = cell[1] ?? "", inner = cell[2] ?? "";
      const ref = /\br="([A-Z]+\d+)"/.exec(attributes)?.[1];
      const type = /\bt="([^"]+)"/.exec(attributes)?.[1];
      const raw = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
      let value = "";
      if (type === "s" && raw !== undefined) value = shared[Number(raw)] ?? "";
      else if (type === "inlineStr") value = inlineText(inner);
      else if (type === "b" && raw !== undefined) value = raw === "1" ? "TRUE" : "FALSE";
      else if (raw !== undefined) value = decodeXml(raw);
      const at = ref ? columnIndex(ref) : next;
      next = at + 1;
      if (!value) continue;
      takeRoom(Math.max(0, at - cells.length) + value.length + 1);
      while (cells.length < at) cells.push("");
      cells[at] = value.replace(/[\t\n\r]+/g, " ");
    }
    if (cells.length) rows.push(cells.join("\t"));
  }
  return rows.join("\n");
}

const attribute = (tag: string, name: string): string => decodeXml(new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? "");

async function zipDocumentText(path: string, extension: string): Promise<string> {
  const entries = await readZipDirectory(path, ZIP_MAX_ENTRIES);
  const member = (name: string) => entries.find((entry) => entry.name === name);
  const read = async (entry: ZipMember | undefined) => entry ? (await readZipMember(path, entry, MEMBER_MAX_BYTES)).toString("utf8") : "";
  const listedParts = async (folder: "ppt" | "xl", list: string, item: RegExp) => {
    const relationships = (await read(member(`${folder}/_rels/${list}.rels`))).matchAll(/<Relationship\b[^>]*>/g);
    const targets = new Map([...relationships].map(([tag]) => [attribute(tag, "Id"), attribute(tag, "Target")]));
    return [...(await read(member(`${folder}/${list}`))).matchAll(item)].map(([tag]) => ({
      name: attribute(tag, "name"),
      part: member(posix.resolve(`/${folder}`, targets.get(attribute(tag, "\\w+:id")) ?? "").slice(1)),
    }));
  };
  if (extension === ".docx") return runsText(await read(member("word/document.xml")), "w");
  if (extension === ".pptx") {
    const slides = await listedParts("ppt", "presentation.xml", /<p:sldId\b[^>]*>/g);
    const parts: string[] = [];
    for (const [index, slide] of slides.entries()) parts.push(`Slide ${index + 1}\n${runsText(await read(slide.part), "a").trim()}`);
    return parts.join("\n\n");
  }
  if (extension === ".xlsx") {
    const shared = sharedTexts(await read(member("xl/sharedStrings.xml")));
    const parts: string[] = [];
    for (const sheet of await listedParts("xl", "workbook.xml", /<(?:\w+:)?sheet\b[^>]*>/g)) parts.push(`Sheet: ${sheet.name}\n${sheetText(await read(sheet.part), shared)}`);
    return parts.join("\n\n");
  }
  return openDocumentText(await read(member("content.xml")));
}

parentPort!.postMessage({ ready: true });
const { path, extension } = workerData as { path: string; extension: string };
let reply: OfficeTextReply;
try {
  reply = { text: tidy(await zipDocumentText(path, extension)) };
} catch (error) {
  reply = { error: error instanceof TooMuchText ? "large" : "corrupt" };
}
parentPort!.postMessage(reply);
