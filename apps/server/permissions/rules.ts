import type { IncomingMessage } from "node:http";

import { cleanRule, ruleIn, RULE_LISTS, withoutRule, withRule, withRuleChanged, type PermissionRules, type RuleList } from "../../../packages/shared/permission-rules.ts";
import type { OptionCardData } from "../../../packages/shared/wire.ts";
import type { RequestAuth } from "../request-auth.ts";
import { PASS, type RouteHandler } from "../routes/table.ts";
import type { Store } from "../store.ts";

export interface SavedRules {
  read(): PermissionRules;
  save(rules: PermissionRules): void;
}

export type RuleChange = { ok: true; rules: PermissionRules } | { ok: false; status: number; error: string };

export interface CardRules {
  add(list: RuleList, rule: string): RuleChange;
  change(list: RuleList, from: string, to: string): RuleChange;
  savingRule(threadId: string, requestId: string, allow: () => Promise<unknown>): Promise<void>;
  saveFromExpiredCard(threadId: string, requestId: string): RuleChange;
  undoFromCard(threadId: string, requestId: string): RuleChange;
}

const NO_CARD: RuleChange = { ok: false, status: 404, error: "No such card in this chat." };

export function createCardRules({ saved, store, ruleTakenBack }: { saved: SavedRules; store: Pick<Store, "messagesFor" | "patchMessage">; ruleTakenBack(): void }): CardRules {
  const cardOf = (threadId: string, requestId: string) => store.messagesFor(threadId).find((message) => message.card?.requestId === requestId);
  const change = (rules: PermissionRules): RuleChange => {
    saved.save(rules);
    return { ok: true, rules };
  };
  const patch = (threadId: string, messageId: string, card: OptionCardData, ruleSaved: OptionCardData["ruleSaved"]) =>
    store.patchMessage(threadId, messageId, { card: { ...card, ruleSaved } });

  return {
    add(list, text) {
      const rule = cleanRule(text);
      if (!rule) return { ok: false, status: 400, error: "A rule needs some words." };
      return change(withRule(saved.read(), list, rule));
    },
    change(list, from, to) {
      const before = saved.read();
      if (!ruleIn(before[list], from)) return { ok: false, status: 409, error: "That rule is no longer in the list." };
      const done = change(withRuleChanged(before, list, from, to));
      ruleTakenBack();
      return done;
    },
    async savingRule(threadId, requestId, allow) {
      const offered = cardOf(threadId, requestId)?.card, rule = offered?.ruleOffer;
      if (!rule || offered.answered || offered.ruleSaved) {
        await allow();
        return;
      }
      const before = saved.read(), wasThere = Boolean(ruleIn(before.neverAsk, rule));
      if (!wasThere) change(withRule(before, "neverAsk", rule));
      try {
        await allow();
      } finally {
        const message = cardOf(threadId, requestId), card = message?.card;
        if (message && card?.answered === "allow" && !card.expired) patch(threadId, message.id, card, { rule, ...(wasThere ? { wasThere: true as const } : {}) });
        else if (!wasThere) {
          change(withoutRule(saved.read(), "neverAsk", rule));
          ruleTakenBack();
        }
      }
    },
    saveFromExpiredCard(threadId, requestId) {
      const message = cardOf(threadId, requestId), card = message?.card;
      if (!message || !card) return NO_CARD;
      const rule = card.ruleOffer;
      if (!rule || card.ruleSaved) return { ok: false, status: 409, error: "This card offers no rule to save." };
      if (!card.expired) return { ok: false, status: 409, error: "Answer the card first." };
      const before = saved.read(), wasThere = Boolean(ruleIn(before.neverAsk, rule));
      const done = change(withRule(before, "neverAsk", rule));
      patch(threadId, message.id, card, { rule, ...(wasThere ? { wasThere: true as const } : {}) });
      return done;
    },
    undoFromCard(threadId, requestId) {
      const message = cardOf(threadId, requestId), card = message?.card;
      if (!message || !card?.ruleSaved) return NO_CARD;
      if (card.ruleSaved.undone || card.ruleSaved.wasThere) return { ok: false, status: 409, error: "This card added no rule that could be taken back." };
      const done = change(withoutRule(saved.read(), "neverAsk", card.ruleSaved.rule));
      ruleTakenBack();
      patch(threadId, message.id, card, { rule: card.ruleSaved.rule, undone: true });
      return done;
    },
  };
}

export const PERMISSION_RULES_PATH = "/api/permission-rules";
const CARD_RULE = /^\/api\/threads\/([\w-]+)\/card-rule$/u;

export function createPermissionRulesRoute(deps: { rules: CardRules; person(auth: RequestAuth, req: IncomingMessage): boolean }): RouteHandler {
  return async ({ method, path, req, res, json, auth, readBody }) => {
    const answer = (done: RuleChange) => (done.ok ? json(res, 200, { ok: true, rules: done.rules }) : json(res, done.status, { error: done.error }));
    const bodyOf = async (): Promise<Record<string, unknown>> => {
      const body: unknown = await readBody(req);
      return body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};
    };
    if (path === PERMISSION_RULES_PATH && method === "POST") {
      if (!deps.person(auth, req)) return json(res, 403, { error: "Only the person adds a rule: propose it with permissions.propose-rule, which asks them on a card." });
      const body = await bodyOf();
      const list = RULE_LISTS.find((name) => name === body.list);
      if (!list || typeof body.rule !== "string") return json(res, 400, { error: "list must be askFirst or neverAsk, and rule the rule's words" });
      return answer(deps.rules.add(list, body.rule));
    }
    if (path === PERMISSION_RULES_PATH && method === "PATCH") {
      if (!deps.person(auth, req)) return json(res, 403, { error: "Only the person changes or removes a rule." });
      const body = await bodyOf();
      const list = RULE_LISTS.find((name) => name === body.list);
      if (!list || typeof body.from !== "string" || typeof body.to !== "string") return json(res, 400, { error: "list must be askFirst or neverAsk, from the rule as it is, and to its new words, empty to remove it" });
      return answer(deps.rules.change(list, body.from, body.to));
    }
    const card = method === "POST" ? CARD_RULE.exec(path) : null;
    if (!card) return PASS;
    if (!deps.person(auth, req)) return json(res, 403, { error: "Only the person saves or takes back a rule from a card." });
    const body = await bodyOf();
    if (typeof body.requestId !== "string") return json(res, 400, { error: "requestId must name the card" });
    return answer(body.save === false ? deps.rules.undoFromCard(card[1]!, body.requestId) : deps.rules.saveFromExpiredCard(card[1]!, body.requestId));
  };
}
