import type { Routine } from "@/lib/routines";
import { api, type Action, type Bot } from "@/state/store";

export interface AddedTemplate {
  bots: Bot[];
  routines?: Routine[];
  connections?: unknown[];
  renamedSkills?: Record<string, string>;
  presets?: unknown[];
  first?: Bot;
  alreadyAdded?: boolean;
}

export interface TemplateOpening {
  skills: readonly string[];
  startingSkill?: string;
}

async function openChat(botId: string, renamed: Record<string, string> = {}, opening?: TemplateOpening): Promise<void> {
  for (const skill of opening?.skills ?? []) {
    await api(`/api/bots/${botId}/skills/${encodeURIComponent(renamed[skill] ?? skill)}`, { method: "PATCH", body: JSON.stringify({ enabled: true }) }).catch(() => {});
  }
  const starting = opening?.startingSkill, skill = starting && (renamed[starting] ?? starting);
  await api(`/api/bots/${botId}/intro`, { method: "POST", body: JSON.stringify({ origin: "import", ...(skill ? { skill } : {}) }) }).catch(() => {});
}

export async function addTemplate(manifest: unknown, dispatch: (action: Action) => void, opening?: TemplateOpening): Promise<AddedTemplate> {
  // SAFETY: this endpoint is owned by the app and returns the imported records.
  const response = (await api("/api/teams/import?mode=add", { method: "POST", body: JSON.stringify(manifest) })) as AddedTemplate;
  if (response.alreadyAdded) return { bots: [], alreadyAdded: true };
  for (const bot of response.bots) dispatch({ type: "botAdded", bot });
  for (const routine of response.routines ?? []) dispatch({ type: "routinePatched", routine });
  const first = response.bots.find((bot) => !bot.hidden);
  if (first) {
    dispatch({ type: "select", id: first.id });
    void openChat(first.id, response.renamedSkills, opening);
  }
  return { ...response, ...(first ? { first } : {}) };
}
