import type { NewBotDefaults } from "../../../../packages/shared/new-bot-defaults";
import { api, type Action, type Bot } from "@/state/store";
import { BotCreationDraft } from "./bot-creation-draft";
import { createConfiguredBot } from "./create-configured-bot";
import { t } from "./i18n";
import { onDevice } from "./on-device";
import { readBotDefaults, type BotDefaultsAnswer } from "./bot-defaults-prefetch";

export type { BotDefaultsAnswer } from "./bot-defaults-prefetch";

/** The saved New bot defaults, with the workspace's default AI when they name none; `named` also gives the bot a name. */
export function startingTemplate(answer: BotDefaultsAnswer, named: boolean): NewBotDefaults {
  const template = structuredClone(answer.defaults);
  const selection = template.profile.modelSelection;
  if (!selection || (selection.instanceId === "" && selection.model === "")) template.profile.modelSelection = answer.modelSelection;
  if (named) template.profile.name = template.profile.name?.trim() || answer.suggestedName;
  return template;
}

/** `name`, or the first "name 2", "name 3"… that no bot here has. */
export function freeName(name: string, bots: ReadonlyArray<Pick<Bot, "name">>): string {
  const taken = new Set(bots.map((bot) => bot.name.trim().toLowerCase()));
  if (!taken.has(name.trim().toLowerCase())) return name;
  for (let next = 2; ; next++) if (!taken.has(`${name} ${next}`.toLowerCase())) return `${name} ${next}`;
}

/** The bot writes its own hello as its chat opens, from `template` too when it was made from a ready-made bot; the
 * server skips it once anyone has spoken there, and a bot with no AI to answer says a fixed hello. */
export function greetNewBot(bot: Pick<Bot, "id">, request: typeof api = api, template?: string): void {
  void request(`/api/bots/${bot.id}/intro`, { method: "POST", ...(template ? { body: JSON.stringify({ template }) } : {}) }).catch(() => {});
}

/** A bot just made joins the sidebar and, unless the caller keeps its own place, its chat opens and the bot greets
 * the person there. */
export function announceNewBot(dispatch: (action: Action) => void, bot: Bot, warnings: readonly string[],
  { preserveSelection = false, template, request = api }: { preserveSelection?: boolean; template?: string; request?: typeof api }) {
  if (!preserveSelection) greetNewBot(bot, request, template);
  dispatch({ type: "botAdded", bot, preserveSelection });
  if (warnings.length) dispatch({ type: "error", message: warnings.join("\n") });
}

async function createNewBot(section: string | undefined, bots: readonly Bot[], request: typeof api,
  choices?: Extract<Action, { type: "newBot" }>["choices"]) {
  const template = startingTemplate(await readBotDefaults(request), true);
  if (choices) Object.assign(template.profile, { name: choices.name, color: choices.color });
  template.profile.name = freeName(template.profile.name!.trim(), bots);
  if (section !== undefined) template.profile.section = section;
  const draft = new BotCreationDraft(template, () => {});
  const startsOnAsk = draft.bot.approvalMode === "auto" && draft.bot.computer === "local";
  if (startsOnAsk) draft.patch({ approvalMode: "ask" });
  return { ...await createConfiguredBot(draft, request, undefined, undefined, choices?.look, choices?.body), startsOnAsk };
}

/** New bot: a bot made at once from the New bot defaults, with its chat open and ready for the first message. */
export async function makeNewBot(action: Extract<Action, { type: "newBot" }>, bots: readonly Bot[], dispatch: (action: Action) => void,
  here: typeof api = api): Promise<void> {
  const request = action.device ? onDevice(here, action.device) : here;
  let made: Awaited<ReturnType<typeof createNewBot>>;
  try {
    made = await createNewBot(action.section, bots, request, action.choices);
  } catch (cause) {
    const message = t("newBot.failed", { error: cause instanceof Error ? cause.message : String(cause) });
    if (action.onError) action.onError(message);
    else dispatch({ type: "error", message });
    return;
  }
  announceNewBot(dispatch, made.bot, made.warnings, { preserveSelection: action.preserveSelection, request });
  if (made.startsOnAsk) dispatch({ type: "notice", notice: { kind: "note", botName: null, text: t("newBot.startsOnAsk", { name: made.bot.name }) } });
  action.onCreated?.(made.bot);
}
