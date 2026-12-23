import type { RoutineRequestDefinition } from "../../packages/shared/routine-request.ts";
import { redactSecretsInText } from "./redact.ts";
import { similarJob } from "./routine-bot-guard.ts";
import { inputFromDefinition } from "./routine-request-input.ts";
import type { RoutineRequestMessage, RoutineRequestStore } from "./routine-requests.ts";
import { shapeNewRoutine } from "./routine-shape.ts";
import type { Routine } from "./routines.ts";

const jobOf = (definition: RoutineRequestDefinition) => ({ name: definition.name, prompt: definition.instructions });

/** What a suggested routine will be once added, so its card shows exactly that. */
export function asAdded(definition: RoutineRequestDefinition, botId: string, now: number): RoutineRequestDefinition {
  const { schedule } = shapeNewRoutine(inputFromDefinition(definition, botId, now));
  return definition.schedule.type === "interval" && schedule.type === "interval" && schedule.window
    ? { ...definition, schedule: { ...definition.schedule, window: schedule.window } }
    : definition;
}

function suggestionLike(messages: RoutineRequestMessage[], definition: RoutineRequestDefinition): RoutineRequestMessage | undefined {
  return messages.find(({ card }) => {
    const request = card?.routineRequest;
    return request?.suggested && !card?.expired && request.operation.action === "create" &&
      similarJob(jobOf(request.operation.routine), jobOf(definition));
  });
}

/** Why this isn't suggested: the bot already does it, or already offered it in this chat. */
export function repeatedSuggestion(definition: RoutineRequestDefinition, botRoutines: Routine[], messages: RoutineRequestMessage[]): string | undefined {
  const existing = botRoutines.find((routine) => similarJob(routine, jobOf(definition)));
  if (existing) return `Nothing was suggested: "${redactSecretsInText(existing.name)}" (trigger_id ${existing.id}) already does this.`;
  if (suggestionLike(messages, definition)) return "You already suggested this here, so nothing was added. Leave it, unless they ask for it: then create it without suggest.";
}

/** The person asked for it in words, so its open suggestion has nothing left to add. */
export function closeSuggestion(store: RoutineRequestStore, threadId: string, definition: RoutineRequestDefinition): void {
  const message = suggestionLike(store.messagesFor(threadId), definition);
  if (message?.card && !message.card.answered) store.patchMessage(threadId, message.id, { card: { ...message.card, answered: "unavailable" } });
}
