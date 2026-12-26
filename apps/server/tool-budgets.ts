import type { ToolBudget } from "../../packages/shared/tool-budget.ts";

const budgets = new Map<string, ToolBudget>();

/** Each bot's last chat-engine turn, kept until the server restarts. */
export function noteToolBudget(botId: string | undefined, budget: ToolBudget): void {
  if (!botId) return;
  budgets.set(botId, budget);
}

export function toolBudgetOf(botId: string): ToolBudget | undefined {
  return budgets.get(botId);
}

export function forgetToolBudgets(): void {
  budgets.clear();
}
