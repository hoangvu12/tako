/** An absent style means "default". */
export const REPLY_STYLES = ["default", "conversational"] as const;
export type ReplyStyle = (typeof REPLY_STYLES)[number];

export function isConversational(style: ReplyStyle | undefined): boolean {
  return style === "conversational";
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const LIST_OR_TABLE = /^ {0,3}([-*+]\s|\d{1,3}[.)]\s|\|)/;
const DESTINATION = String.raw`(?:\([^)]*\)|\[[^\]]*\])`;
const IMAGE = String.raw`!\[[^\]]*\]${DESTINATION}?`;
const IMAGE_LINE = new RegExp(String.raw`^ {0,3}(?:(?:${IMAGE}|\[${IMAGE}\]${DESTINATION})[ \t]*)+$`);
const imagesOnly = (part: string) => part.split("\n").every((line) => !line.trim() || IMAGE_LINE.test(line));

export interface ReplyPart {
  text: string;
  /** Where the part begins in the whole reply, so offsets inside it can be read against the stored message. */
  start: number;
}

/** Splits on blank lines but never inside a code fence, and keeps one loose list or table, or a run of pictures, together. An unclosed fence keeps the rest in the last part, so finished parts never change. Each part is the reply's own text, unchanged. */
export function splitConversationalReply(text: string): ReplyPart[] {
  const parts: ReplyPart[] = [];
  let current: string[] = [];
  let currentStart = 0;
  let fence: string | null = null;
  const flush = () => {
    // Leading indentation can make a code block, so only trailing space goes.
    const block = current.join("\n").trimEnd();
    current = [];
    if (!block.trim()) return;
    const prev = parts.at(-1);
    const sameList = (part: ReplyPart) => LIST_OR_TABLE.test(block) && LIST_OR_TABLE.test(part.text.split("\n").at(-1) ?? "");
    if (prev !== undefined && (sameList(prev) || (imagesOnly(block) && imagesOnly(prev.text)))) {
      prev.text = text.slice(prev.start, currentStart + block.length);
    } else parts.push({ text: block, start: currentStart });
  };
  let at = 0;
  for (const line of text.split("\n")) {
    const lineStart = at;
    at += line.length + 1;
    if (!current.length) currentStart = lineStart;
    const open = FENCE.exec(line);
    if (fence) {
      current.push(line);
      if (open && open[1][0] === fence[0] && open[1].length >= fence.length && line.trim() === open[1]) fence = null;
      continue;
    }
    if (open) {
      fence = open[1];
      current.push(line);
      continue;
    }
    if (!line.trim()) flush();
    else current.push(line);
  }
  flush();
  return parts;
}
