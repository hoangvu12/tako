export type ScriptListWhat = "facts" | "emails" | "messages" | "bots" | "chats" | "changes";

export interface ScriptListItem {
  what: ScriptListWhat;
  title: string;
  text: string;
  name?: string;
  names?: string[];
  bot?: { id: string; name: string };
  email?: { to: string; subject: string };
  app?: string;
  state?: "running" | "done" | "failed" | "unknown";
  error?: string;
}

export interface ScriptWords { title: string; steps?: string[]; code: string; first?: string }

export interface ScriptListCardField {
  scriptList?: { items: ScriptListItem[] };
  script?: ScriptWords;
}

const THINGS = {
  facts: { one: "server.scriptList.facts.one", other: "server.scriptList.facts.other" },
  emails: { one: "server.scriptList.emails.one", other: "server.scriptList.emails.other" },
  messages: { one: "server.scriptList.messages.one", other: "server.scriptList.messages.other" },
  bots: { one: "server.scriptList.bots.one", other: "server.scriptList.bots.other" },
  chats: { one: "server.scriptList.chats.one", other: "server.scriptList.chats.other" },
  changes: { one: "server.scriptList.changes.one", other: "server.scriptList.changes.other" },
} as const;
const WORDS = {
  facts: { do: "server.scriptList.do.remove", done: "server.scriptList.done.remove", none: "server.scriptList.none.remove" },
  emails: { do: "server.scriptList.do.send", done: "server.scriptList.done.send", none: "server.scriptList.none.send" },
  messages: { do: "server.scriptList.do.send", done: "server.scriptList.done.send", none: "server.scriptList.none.send" },
  bots: { do: "server.scriptList.do.delete", done: "server.scriptList.done.delete", none: "server.scriptList.none.delete" },
  chats: { do: "server.scriptList.do.delete", done: "server.scriptList.done.delete", none: "server.scriptList.none.delete" },
  changes: { do: "server.scriptList.do.change", done: "server.scriptList.done.change", none: "server.scriptList.none.change" },
} as const;
type Line = "doFrom" | "both" | "ask" | "allow" | "deny" | "dontSend";
type Counted = (typeof THINGS)[ScriptListWhat];
type Tenses = (typeof WORDS)[ScriptListWhat];

export type ScriptListKey = Counted["one" | "other"] | Tenses["do" | "done" | "none"] | `server.scriptList.${Line}`;
type Say = (key: ScriptListKey, params?: Record<string, string | number>) => string;

const thingsIn = (items: readonly ScriptListItem[]) => items.reduce((count, { names }) => count + (names?.length ?? 1), 0);

function countsOf(items: readonly ScriptListItem[]): Array<[ScriptListWhat, number]> {
  const kinds = [...new Set(items.map(({ what }) => what))];
  return kinds.length > 2 ? [["changes", items.length]] : kinds.map((kind) => [kind, thingsIn(items.filter(({ what }) => what === kind))]);
}

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
const things = (say: Say, kind: ScriptListWhat, count: number) => say(THINGS[kind][count === 1 ? "one" : "other"], { count });

function inWords(items: readonly ScriptListItem[], tense: "do" | "done", say: Say): string {
  const [first, last] = countsOf(items).map(([kind, count]) => say(WORDS[kind][tense], { things: things(say, kind, count) }));
  return last ? say("server.scriptList.both", { first: first!, last: lowerFirst(last) }) : first!;
}

const onlyChange = (items: readonly ScriptListItem[]) => (items.length === 1 && items[0]!.what === "changes" ? items[0] : undefined);

export const botsOf = (items: readonly ScriptListItem[]): Array<{ id: string; name: string }> =>
  [...new Map(items.flatMap(({ bot }) => (bot ? [[bot.id, bot] as const] : []))).values()];

export const scriptListToDo = (items: readonly ScriptListItem[], say: Say): string => onlyChange(items)?.title ?? inWords(items, "do", say);
export const scriptListDone = (items: readonly ScriptListItem[], say: Say): string => inWords(items, "done", say);
export function scriptListNothingDone(items: readonly ScriptListItem[], say: Say): string {
  const lines = new Set(items.map(({ what }) => WORDS[what].none)), [line] = lines;
  return say(lines.size === 1 ? line! : WORDS.changes.none);
}

export function scriptListQuestion(items: readonly ScriptListItem[], say: Say): string {
  const bots = botsOf(items);
  const what = items.every((item) => item.what === "facts") && bots.length
    ? say("server.scriptList.doFrom", { things: things(say, "facts", thingsIn(items)), bots: bots.length === 1 ? bots[0]!.name : things(say, "bots", bots.length) })
    : scriptListToDo(items, say);
  return say("server.scriptList.ask", { what });
}

export const scriptListButtons = (items: readonly ScriptListItem[], say: Say): [yes: string, no: string] => [
  onlyChange(items) ? say("server.scriptList.allow") : inWords(items, "do", say),
  say(items.every(({ what }) => what === "emails" || what === "messages") ? "server.scriptList.dontSend" : "server.scriptList.deny"),
];
