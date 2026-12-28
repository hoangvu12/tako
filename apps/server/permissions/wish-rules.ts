import { listIsFull, ruleIn, withRule } from "../../../packages/shared/permission-rules.ts";
import type { SavedRules } from "./rules.ts";

export interface WishRules {
  save(rule: string): "saved" | "there" | "full";
  stands(rule: string): boolean;
  takeBack(rules: readonly string[]): void;
}

export function createWishRules({ saved, ruleTakenBack }: { saved: SavedRules; ruleTakenBack(): void }): WishRules {
  const neverAsk = () => saved.read().neverAsk;
  return {
    save(rule) {
      const rules = saved.read();
      if (ruleIn(rules.neverAsk, rule)) return "there";
      if (listIsFull(rules.neverAsk)) return "full";
      saved.save(withRule(rules, "neverAsk", rule));
      return "saved";
    },
    stands: (rule) => neverAsk().includes(rule),
    takeBack(gone) {
      const rules = saved.read(), left = rules.neverAsk.filter((rule) => !gone.includes(rule));
      if (left.length === rules.neverAsk.length) return;
      saved.save({ ...rules, neverAsk: left });
      ruleTakenBack();
    },
  };
}
