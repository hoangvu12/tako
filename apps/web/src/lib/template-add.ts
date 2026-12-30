import type { Routine } from "@/lib/routines";
import { activeLocale, t } from "@/lib/i18n";
import { api, type Action, type Bot } from "@/state/store";

export interface AddedTemplate {
  bots: Bot[];
  routines?: Routine[];
  connections?: unknown[];
  presets?: unknown[];
  first?: Bot;
  alreadyAdded?: boolean;
}

export interface TemplateOpening {
  skills: readonly string[];
  startingSkill?: string;
}

const SKILLS_NAMED = 3;
const listed = (names: readonly string[]) => names.length > SKILLS_NAMED ? `${names.slice(0, SKILLS_NAMED).join(", ")}, …` : new Intl.ListFormat(activeLocale(), { type: "conjunction" }).format(names);

async function openChat({ id, name }: Bot, dispatch: (action: Action) => void, opening?: TemplateOpening): Promise<void> {
  const stillOff: string[] = [];
  for (const skill of opening?.skills ?? []) {
    await api(`/api/bots/${id}/skills/${encodeURIComponent(skill)}`, { method: "PATCH", body: JSON.stringify({ enabled: true }) }).catch(() => stillOff.push(skill));
  }
  const skill = opening?.startingSkill;
  const isGreeting = await api(`/api/bots/${id}/intro`, { method: "POST", body: JSON.stringify({ origin: "import", ...(skill ? { skill } : {}) }) }).then(() => true, () => false);
  const missing = [
    ...(stillOff.length ? [t("newBot.skillsStillOff", { name, skills: listed(stillOff) })] : []),
    ...(isGreeting ? [] : [t("newBot.noFirstMessage", { name })]),
  ];
  if (missing.length) dispatch({ type: "error", message: missing.join("\n") });
}

export async function addTemplate(manifest: unknown, dispatch: (action: Action) => void, opening?: TemplateOpening): Promise<AddedTemplate> {
  const response = (await api("/api/teams/import?mode=add", { method: "POST", body: JSON.stringify(manifest) })) as AddedTemplate;
  if (response.alreadyAdded) return { bots: [], alreadyAdded: true };
  for (const bot of response.bots) dispatch({ type: "botAdded", bot });
  for (const routine of response.routines ?? []) dispatch({ type: "routinePatched", routine });
  const first = response.bots.find((bot) => !bot.hidden);
  if (first) {
    dispatch({ type: "select", id: first.id });
    void openChat(first, dispatch, opening);
  }
  return { ...response, ...(first ? { first } : {}) };
}
