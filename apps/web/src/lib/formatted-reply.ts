import type { Link } from "../../../../packages/shared/cards/links";
import { pullRequestKey } from "../../../../packages/shared/pull-request";
import { linkAlone, parsePullRequestUrl, type PullRequestLink } from "./github-refs";
import { linkListAt } from "./link-list";

interface TextPart {
  text: string;
  start: number;
}

export type ProseBlock = TextPart & { kind: "prose" };
export type PullBlock = TextPart & { kind: "pull"; pull: PullRequestLink };
export type LinksBlock = TextPart & { kind: "links"; links: Link[] };
export type SaidBlock = ProseBlock | PullBlock | LinksBlock;
export type ReplyBlock = SaidBlock | (TextPart & { kind: "table" });

const PIPE_ROW = /^ {0,3}\|/;
const DELIMITER_ROW = /^ {0,3}\|?(?: *:?-+:? *\|)+(?: *:?-+:? *)?$/;
const FENCE = /^ {0,3}(```|~~~)/;
const LIST_OR_QUOTE = /^ {0,3}(?:[-*+][ \t]|\d{1,9}[.)][ \t]|>)/;
const HEADING_UNDERLINE = /^ {0,3}(?:=+|-+)[ \t\r]*$/;

function cutBlocks<Block extends TextPart>(text: string, offset: number, find: (lines: readonly string[], index: number) => { end: number; block: (part: TextPart) => Block } | null): Array<ProseBlock | Block> {
  const lines = text.split("\n");
  const starts: number[] = [];
  for (let index = 0, at = 0; index <= lines.length; index++) {
    starts.push(at);
    at += (lines[index]?.length ?? 0) + 1;
  }
  const blocks: Array<ProseBlock | Block> = [];
  const push = (from: number, to: number, block: (part: TextPart) => ProseBlock | Block) => {
    while (from < to && !lines[from]!.trim()) from++;
    while (to > from && !lines[to - 1]!.trim()) to--;
    if (from === to) return;
    blocks.push(block({ text: text.slice(starts[from], starts[to]! - 1).replace(/\r$/, ""), start: offset + starts[from]! }));
  };
  const prose = (part: TextPart): ProseBlock => ({ kind: "prose", ...part });
  let from = 0;
  let fence: string | null = null;
  for (let index = 0; index < lines.length; index++) {
    const marker = FENCE.exec(lines[index]!)?.[1];
    if (marker && (!fence || marker === fence)) fence = fence ? null : marker;
    const found = fence || marker ? null : find(lines, index);
    if (!found) continue;
    push(from, index, prose);
    push(index, found.end, found.block);
    from = found.end;
    index = found.end - 1;
  }
  push(from, lines.length, prose);
  return blocks.length ? blocks : [prose({ text, start: offset })];
}

function tableEndAt(lines: readonly string[], index: number): number | null {
  if (!PIPE_ROW.test(lines[index]!) || !DELIMITER_ROW.test(lines[index + 1]?.replace(/\r$/, "") ?? "")) return null;
  let end = index + 2;
  while (end < lines.length && PIPE_ROW.test(lines[end]!)) end++;
  return end;
}

function pullAt(lines: readonly string[], index: number): PullRequestLink | null {
  const line = lines[index]!;
  const pull = /^\s/.test(line) ? null : parsePullRequestUrl(linkAlone(line) ?? undefined);
  if (!pull || linkAlone(lines[index - 1] ?? "") || linkAlone(lines[index + 1] ?? "")) return null;
  for (let above = index - 1; lines[above]?.trim(); above--) if (LIST_OR_QUOTE.test(lines[above]!)) return null;
  return pull;
}

export function cutPullRequests({ text, start }: TextPart, cards: ReadonlySet<string> | "all"): Array<ProseBlock | PullBlock> {
  if (cards !== "all" && !cards.size) return [{ kind: "prose", text, start }];
  return cutBlocks(text, start, (lines, index) => {
    const pull = pullAt(lines, index);
    if (!pull || (cards !== "all" && !cards.has(pullRequestKey(pull)))) return null;
    return { end: HEADING_UNDERLINE.test(lines[index + 1] ?? "") ? index + 2 : index + 1, block: (part) => ({ kind: "pull", pull, ...part }) };
  });
}

export function cutCards(part: TextPart, pullRequests: ReadonlySet<string>, wholeText: string): SaidBlock[] {
  return cutBlocks<LinksBlock>(part.text, part.start, (lines, index) => {
    const list = linkListAt(lines, index, wholeText.slice(0, part.start));
    return list && { end: list.end, block: (block) => ({ kind: "links", links: list.links, ...block }) };
  }).flatMap((block): SaidBlock[] => block.kind === "prose" ? cutPullRequests(block, pullRequests) : [block]);
}

export function splitReplyBlocks(text: string, cards: ReadonlySet<string> = new Set()): ReplyBlock[] {
  const tables = cutBlocks<TextPart & { kind: "table" }>(text, 0, (lines, index) => {
    const end = tableEndAt(lines, index);
    return end === null ? null : { end, block: (part) => ({ kind: "table", ...part }) };
  });
  return tables.flatMap((block): ReplyBlock[] => block.kind === "prose" ? cutCards(block, cards, text) : [block]);
}
