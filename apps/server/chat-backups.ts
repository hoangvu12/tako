import type { ProviderAdapter } from "./contracts.ts";
import type { ChatBackup } from "./drivers/chat-fallback.ts";
import type { ModelSelection } from "../../packages/shared/wire.ts";

type Engine = { instanceId: string; driverKind: string; enabled?: boolean; adapter: Pick<ProviderAdapter, "chatCompletion" | "chatSeesImages"> };

export function chatBackups(selections: readonly Pick<ModelSelection, "instanceId" | "model">[], engine: (instanceId: string) => Engine | null | undefined,
  name: (instanceId: string) => string, from: string): ChatBackup[] {
  return selections.flatMap((selection) => {
    const found = selection.instanceId === from ? undefined : engine(selection.instanceId);
    const complete = found && found.enabled !== false ? found.adapter.chatCompletion : undefined;
    return complete && selection.model.trim() ? [{ name: name(selection.instanceId), model: selection.model, complete, seesImages: found?.adapter.chatSeesImages?.(selection.model) === true }] : [];
  });
}
