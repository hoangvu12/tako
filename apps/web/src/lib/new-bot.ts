import { api, type Action, type Bot } from "@/state/store";
import { BotCreationDraft } from "./bot-creation-draft";
import { createConfiguredBot } from "./create-configured-bot";
import { t } from "./i18n";
import { onDevice } from "./on-device";
import { askBotDefaults, startingTemplate, type BotDefaultsAnswer } from "@/state/server-data/bot-defaults";

export function freeName(name: string, bots: ReadonlyArray<Pick<Bot, "name">>): string {
  const taken = new Set(bots.map((bot) => bot.name.trim().toLowerCase()));
  if (!taken.has(name.trim().toLowerCase())) return name;
  for (let next = 2; ; next++) if (!taken.has(`${name} ${next}`.toLowerCase())) return `${name} ${next}`;
}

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
  choices?: Extract<Action, { type: "newBot" }>["choices"], defaults?: BotDefaultsAnswer) {
  const template = startingTemplate(defaults ?? await askBotDefaults(request), true);
  if (choices) Object.assign(template.profile, { name: choices.name, color: choices.color });
  template.profile.name = freeName(template.profile.name!.trim(), bots);
  if (section !== undefined) template.profile.section = section;
  const draft = new BotCreationDraft(template, () => {});
  return createConfiguredBot(draft, request, undefined, choices?.look, choices?.body);
}

export async function makeNewBot(action: Extract<Action, { type: "newBot" }>, bots: readonly Bot[], dispatch: (action: Action) => void,
  here: typeof api = api): Promise<void> {
  const request = action.device ? onDevice(here, action.device) : here;
  let made: Awaited<ReturnType<typeof createNewBot>>;
  try {
    made = await createNewBot(action.section, bots, request, action.choices, action.defaults);
  } catch (cause) {
    const message = t("newBot.failed", { error: cause instanceof Error ? cause.message : String(cause) });
    if (action.onError) action.onError(message);
    else dispatch({ type: "error", message });
    return;
  }
  announceNewBot(dispatch, made.bot, made.warnings, { preserveSelection: action.preserveSelection, request });
  action.onCreated?.(made.bot);
}
