import { z } from "zod";

import { numbersOf, POINT_LIMITS, pointedLabel } from "../../packages/shared/app-frame/point.ts";
import { isDesignPick, type PointedRef } from "../../packages/shared/design/pick.ts";
import { isScreenPick, SCREEN_PICK_LIMITS, withoutSecretsInAddresses, type ScreenPick } from "../../packages/shared/screen-pick.ts";
import { appRow } from "./chat-apps.ts";
import type { AgentCardStore } from "./chat-widgets.ts";
import { designPick, pickNumber, SAME_NUMBERS, type DesignPicks } from "./designs/picks.ts";
import { clean, recordsBlock, recordsText } from "./records-block.ts";

const part = z.object({
  appId: z.string().regex(/^[\w-]{1,128}$/),
  rev: z.number().int().min(0).max(1_000_000),
  tag: z.string().regex(/^[a-z][a-z0-9-]{0,40}$/),
  role: z.string().max(40),
  text: z.string().max(POINT_LIMITS.text * 2),
  selector: z.string().min(1).max(POINT_LIMITS.selector * 2),
  html: z.string().max(POINT_LIMITS.html * 2),
  number: pickNumber.optional(),
}).strict();
const name = z.string().max(SCREEN_PICK_LIMITS.name), address = z.string().max(SCREEN_PICK_LIMITS.address), words = z.string().max(SCREEN_PICK_LIMITS.words);
const screenPick = z.object({
  source: z.literal("screen"),
  app: name, window: name, page: name, url: address, kind: name, label: name, value: words, link: address, text: words, selection: words,
  picture: name,
  number: pickNumber.optional(),
}).strict();
const parts = z.array(z.union([part, designPick, screenPick])).min(1).max(POINT_LIMITS.perMessage);

const BAD = `pointed must list 1 to ${POINT_LIMITS.perMessage} parts of a page or Design in this conversation, or things on the person's screen.`;
const NOTE = "While writing this message the person pointed at parts of your page. To change them, call show_html with that page's app_id.";

const SCREEN_NOTE = `While writing this message the person pointed at something on their own screen; "this" or "here" in it means that.`;
const SCREEN_FIELDS = [
  ["App", "app"], ["Window", "window"], ["Page", "page"], ["Web address", "url"], ["Kind", "kind"], ["Label", "label"], ["Value", "value"], ["Link", "link"],
  ["Text", "text"], ["Selected text", "selection"], ["Picture", "picture"],
] as const satisfies ReadonlyArray<readonly [string, keyof ScreenPick]>;
const ONE_SCREEN_PICK = 20_000;

function screenBlock(pick: ScreenPick, number: number | null): string {
  const lines = SCREEN_FIELDS.flatMap(([title, field]) => (pick[field] ? [`${title}: ${pick[field]}`] : []));
  const which = `${number ? `${number}. ` : ""}${pick.picture ? "The attached picture named below shows only it." : "No picture of it came along."}`;
  return `${which}\n${recordsText("the person's screen, describing what they pointed at", lines.join("\n"), ONE_SCREEN_PICK)}`;
}

export type Pointed = { ok: true; note: string; refs: PointedRef[] } | { ok: false; status: 400 | 404; error: string };

/** Security invariant: a pick's words reach the model only through recordsBlock. null when nothing was pointed at. */
export function preparePointed(store: Pick<AgentCardStore, "messagesFor">, designPicks: Pick<DesignPicks, "checked">, botId: string, threadId: string, value: unknown): Pointed | null {
  if (value === undefined || value === null) return null;
  const parsed = parts.safeParse(value);
  if (!parsed.success) return { ok: false, status: 400, error: BAD };
  const byPage = new Map<string, Array<{ pick: z.infer<typeof part>; number: number | null }>>();
  const screenBlocks: string[] = [];
  const refs: PointedRef[] = [], numbers = numbersOf(parsed.data);
  for (const [index, each] of parsed.data.entries()) {
    if (isDesignPick(each)) {
      const checked = designPicks.checked(botId, each);
      if (!checked) return { ok: false, status: 404, error: "This bot has no such Design. Remove what you pointed at in it." };
      refs.push(checked);
      continue;
    }
    if (isScreenPick(each)) {
      const pick = withoutSecretsInAddresses(each);
      screenBlocks.push(screenBlock(pick, numbers[index]!));
      refs.push({ source: "screen", app: pick.app, label: pick.label, ...(each.number && { number: each.number }) });
      continue;
    }
    byPage.set(each.appId, [...(byPage.get(each.appId) ?? []), { pick: each, number: numbers[index]! }]);
    refs.push({ appId: each.appId, label: pointedLabel(each) ?? `<${each.tag}>`, ...(each.number && { number: each.number }) });
  }
  const blocks: string[] = [];
  for (const [appId, picks] of byPage) {
    const row = appRow(store, threadId, appId);
    if (!row || row.app.source !== "html") return { ok: false, status: 404, error: "That page is not in this conversation." };
    const title = clean(row.app.title, 80);
    const current = (row.app.rev ?? 0) + 1;
    const versions = [...new Set(picks.map(({ pick }) => pick.rev + 1))].map((version) => `version ${version}`).join(" and ");
    const lines = picks.map(({ pick, number }) =>
      `${number ? `${number}. ` : ""}<${pick.tag}>${pick.role ? ` role ${pick.role}` : ""}; text: ${pick.text || "(none)"}; selector: ${pick.selector}; html: ${pick.html}`);
    blocks.push([
      `Page app_id "${appId}" (now version ${current}); the person was looking at ${versions}.`,
      recordsBlock(`the page "${title}", describing what the person pointed at`, lines),
    ].join("\n"));
  }
  const pagesNote = blocks.length ? `${NOTE}${numbers[0] ? ` ${SAME_NUMBERS}` : ""}\n${blocks.join("\n")}\n\n` : "";
  const screenNote = screenBlocks.length ? `${SCREEN_NOTE}\n${screenBlocks.join("\n")}\n\n` : "";
  return { ok: true, note: pagesNote + screenNote, refs };
}
