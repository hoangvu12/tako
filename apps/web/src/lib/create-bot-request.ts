export const CREATE_BOT_EVENT = "tako:open-create-bot";

let pendingSection: string | undefined;

export function openCreateBot(section?: string): void {
  pendingSection = section;
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CREATE_BOT_EVENT));
}

export function takeCreateBotSection(): string | undefined {
  const section = pendingSection;
  pendingSection = undefined;
  return section;
}
