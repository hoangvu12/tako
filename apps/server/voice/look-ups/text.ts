import { plainPreviewText } from "../../../web/src/lib/plain-preview.ts";
import { localDay, localMinute } from "../../local-time.ts";
import { redactSecretsInText } from "../../redact.ts";
import { REPORT_CHARS } from "./contract.ts";

const LONE_SURROGATE = /\p{Surrogate}/gu;

export const spokenText = (text: string): string => redactSecretsInText(plainPreviewText(text));

export function clipAround(text: string, at: number, max: number): string {
  if (text.length <= max) return text;
  const start = Math.max(0, Math.min(at - Math.floor(max / 3), text.length - max + 1));
  const head = start > 0 ? "…" : "";
  const isCutAfter = start + max - head.length < text.length;
  const body = text.slice(start, start + max - head.length - (isCutAfter ? 1 : 0));
  return `${head}${body}${isCutAfter ? "…" : ""}`.replace(LONE_SURROGATE, "");
}

export const clipEnd = (text: string, max: number): string => clipAround(text, 0, max);

export const clipStart = (text: string, max: number): string =>
  text.length <= max ? text : `…${text.slice(text.length - max + 1)}`.replace(LONE_SURROGATE, "");

const DAY_MS = 86_400_000;

export function dateSaid(at: number, now: number): string {
  const days = Math.round((Date.parse(localDay(now)) - Date.parse(localDay(at))) / DAY_MS);
  return `${localMinute(at)}, ${days === 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`}`;
}

const MINUTE_MS = 60_000;

export function timeSpan(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / MINUTE_MS));
  if (minutes < 1) return "under a minute";
  const [count, unit] = minutes < 60 ? [minutes, "minute"] : minutes < 2_880 ? [Math.floor(minutes / 60), "hour"] : [Math.floor(minutes / 1_440), "day"];
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

export const oneLine = (text: string): string => redactSecretsInText(text).replace(/\s+/g, " ").trim();

const ROOM_FOR_REST = 40;

export function fitReport(blocks: readonly string[], room = REPORT_CHARS): string {
  const shown: string[] = [];
  let left = room;
  for (const [index, block] of blocks.entries()) {
    const reserve = index < blocks.length - 1 ? ROOM_FOR_REST : 0;
    if (block.length + reserve > left) {
      if (!shown.length) shown.push(clipEnd(block, left - ROOM_FOR_REST));
      break;
    }
    shown.push(block);
    left -= block.length + 1;
  }
  const hidden = blocks.length - shown.length;
  return [...shown, ...(hidden ? [`(${hidden} more not listed)`] : [])].join("\n");
}

const folded = (text: string): string => ` ${text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

const PREFIX_FROM_CHARS = 4;

export function countWords(text: string, words: readonly string[]): number {
  const searched = folded(text);
  return words.filter((word) => {
    const wanted = folded(word).trimEnd();
    if (wanted.length <= PREFIX_FROM_CHARS) return searched.includes(`${wanted} `);
    return searched.includes(wanted.replace(/(?<=[^s])s$/, ""));
  }).length;
}

export function firstWordAt(text: string, words: readonly string[]): number {
  const lowered = text.toLowerCase();
  const places = words.map((word) => lowered.indexOf(word)).filter((at) => at >= 0);
  return places.length ? Math.min(...places) : 0;
}
