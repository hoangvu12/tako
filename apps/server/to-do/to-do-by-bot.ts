import type { ToDoChange } from "../../../packages/shared/to-do.ts";
import { TO_DO_REFUSALS, type ToDoAnswer, type ToDoHand } from "./to-do-list.ts";
import type { ToDoOnHome } from "./to-do-on-home.ts";

export type ListForBot = Pick<ToDoOnHome, "findToDo" | "addToDo" | "changeToDo">;
type Tracked = { text: string; answer: Exclude<ToDoAnswer, { refused: unknown }> } | { error: string };

const RESULT = { added: "Put on the to-do list", changed: "Changed on the to-do list", known: "Already on the to-do list like that" };

export async function trackByBot(list: ListForBot, { item, name, ...more }: ToDoChange & { item?: string }, changesBy: Exclude<ToDoHand, "person">): Promise<Tracked> {
  let answer: ToDoAnswer;
  if (item) {
    const found = await list.findToDo(item);
    if (!found) return { error: `Nothing on the list, or more than one thing, fits "${item}". Give its id from the list.` };
    answer = await list.changeToDo(found.id, { ...(name ? { name } : {}), ...more }, changesBy);
  } else {
    if (!name) return { error: "Give name for something new, or item for something on the list." };
    answer = await list.addToDo({ name, ...more }, "bot");
  }
  if ("refused" in answer) return { error: `${TO_DO_REFUSALS[answer.refused]}${answer.item ? ` [${answer.item.id}]` : ""}` };
  return { text: `${RESULT[answer.result]}: ${answer.item.name} [${answer.item.id}].`, answer };
}
