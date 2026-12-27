import { rmSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import { DATA_DIR } from "./config.ts";
import type { Notification } from "./notify.ts";
import { Store } from "./store.ts";
import { askToUseComputer, cancelYourComputerAsks, resolveYourComputerAsk, settleYourComputerAsksFor } from "./your-computer-consent.ts";

describe("asking to use one of the person's computers", () => {
  beforeEach(() => rmSync(DATA_DIR, { recursive: true, force: true }));

  function ask() {
    const store = new Store(() => ({ instanceId: "claude", model: "claude-sonnet-5" }));
    const bot = store.createBot({ name: "Nova" });
    const told: (Notification | null)[] = [];
    const turn = { threadId: bot.threadId, generation: "turn-1" };
    const answer = askToUseComputer({ store, notify: (notification) => { told.push(notification); } }, bot, turn, { deviceId: "d1", name: "Workshop" });
    const card = () => store.messagesFor(bot.threadId).find((message) => message.card)!.card!;
    return { answer, card, told, turn };
  }

  it("names the bot and the computer, and tells the person", () => {
    const { card, told } = ask();
    expect(card()).toMatchObject({ title: "Nova wants to use Workshop", requestType: "permission", computer: { deviceId: "d1", name: "Workshop" } });
    expect(told).toHaveLength(1);
  });

  it.each([
    ["allow", true, "always"],
    ["allow", false, "chat"],
    ["deny", false, "deny"],
  ] as const)("takes %s (always: %s) as %s and keeps it on the card", async (behavior, always, expected) => {
    const { answer, card } = ask();
    expect(resolveYourComputerAsk(card().requestId!, behavior, always)).toBe(true);
    expect(await answer).toBe(expected);
    expect(card()).toMatchObject({ answered: behavior, dismissed: false, computer: { answer: expected } });
  });

  it("counts as a no when the turn ends first", async () => {
    const { answer, card, turn } = ask();
    cancelYourComputerAsks(turn.threadId, turn.generation);
    expect(await answer).toBe("deny");
    expect(card()).toMatchObject({ answered: "deny", dismissed: true, expired: true });
  });

  it("keeps on the card that the computer was set to Never allow", async () => {
    const { answer, card } = ask();
    settleYourComputerAsksFor("d1", "never");
    expect(await answer).toBe("deny");
    expect(card()).toMatchObject({ answered: "deny", dismissed: true, computer: { setToNever: true } });
    expect(card().expired).toBeUndefined();
  });
});
