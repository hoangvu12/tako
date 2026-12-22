export interface ReplyBlock {
  kind: "prose" | "table";
  text: string;
  start: number;
}

const PIPE_ROW = /^ {0,3}\|/;
const DELIMITER_ROW = /^ {0,3}\|?(?: *:?-+:? *\|)+(?: *:?-+:? *)?$/;
const FENCE = /^ {0,3}(```|~~~)/;

/** Splits a reply into prose and its tables, so Simple mode can draw each table as its own card. A table starts at a
 * top-level line opening with "|" that a delimiter row follows, and runs while its lines open with "|"; nothing inside a
 * code fence counts. A reply with no table comes back as one prose block. */
export function splitReplyBlocks(text: string): ReplyBlock[] {
  const lines = text.split("\n");
  const starts: number[] = [];
  for (let index = 0, at = 0; index <= lines.length; index++) {
    starts.push(at);
    at += (lines[index]?.length ?? 0) + 1;
  }
  const blocks: ReplyBlock[] = [];
  const push = (kind: ReplyBlock["kind"], from: number, to: number) => {
    while (from < to && !lines[from]!.trim()) from++;
    while (to > from && !lines[to - 1]!.trim()) to--;
    if (from === to) return;
    blocks.push({ kind, text: text.slice(starts[from], starts[to]! - 1).replace(/\r$/, ""), start: starts[from]! });
  };
  let prose = 0;
  let fence: string | null = null;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;
    const marker = FENCE.exec(line)?.[1];
    if (marker && (!fence || marker === fence)) fence = fence ? null : marker;
    if (fence || marker || !PIPE_ROW.test(line) || !DELIMITER_ROW.test(lines[index + 1]?.replace(/\r$/, "") ?? "")) continue;
    let end = index + 2;
    while (end < lines.length && PIPE_ROW.test(lines[end]!)) end++;
    push("prose", prose, index);
    push("table", index, end);
    prose = end;
    index = end - 1;
  }
  push("prose", prose, lines.length);
  return blocks.length ? blocks : [{ kind: "prose", text, start: 0 }];
}
