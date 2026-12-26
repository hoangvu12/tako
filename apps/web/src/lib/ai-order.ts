import { mergeSectionOrder } from "./sidebar-layout";
import { savedList, parseStarred } from "./starred-models";

export const AI_ORDER_KEY = "tako.aiOrder.v1";

export function inAiOrder<T extends { instanceId: string }>(instances: readonly T[], order: readonly string[]): T[] {
  if (order.length === 0) return [...instances];
  const rank = new Map(order.map((id, index) => [id, index]));
  return instances
    .map((instance, index) => ({ instance, index, rank: rank.get(instance.instanceId) }))
    .sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.index - b.index)
    .map(({ instance }) => instance);
}

export function stepAi(ids: readonly string[], id: string, direction: -1 | 1): string[] {
  const from = ids.indexOf(id);
  const to = from + direction;
  if (from < 0 || to < 0 || to >= ids.length) return [...ids];
  const next = [...ids];
  next.splice(from, 1);
  next.splice(to, 0, id);
  return next;
}

export function dropAi(ids: readonly string[], id: string, target: string, place: "before" | "after"): string[] {
  if (id === target || !ids.includes(id) || !ids.includes(target)) return [...ids];
  const next = ids.filter((one) => one !== id);
  next.splice(next.indexOf(target) + (place === "after" ? 1 : 0), 0, id);
  return next;
}

const aiOrder = savedList(AI_ORDER_KEY, "tako-ai-order", parseStarred);

export function useAiOrder(): { order: readonly string[]; reorder: (shown: readonly string[]) => void } {
  const order = aiOrder.useList();
  return { order, reorder: (shown) => aiOrder.save(mergeSectionOrder([...aiOrder.snapshot()], [...shown])) };
}
