import { rmSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import { DATA_DIR } from "./config.ts";
import type { Notification } from "./notify.ts";
import { Store } from "./store.ts";
import { askToUseComputer, cancelYourComputerAsks, claimWithYourComputerConsent, resolveYourComputerAsk, YourComputerDeclined } from "./your-computer-consent.ts";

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
    expect(card()).toMatchObject({ answered: "deny", dismissed: true });
  });
});

describe("claimWithYourComputerConsent", () => {
  const run = (levels: boolean[], answer: "allow" | "deny" = "allow") => {
    const steps: string[] = [];
    let reads = 0;
    const askNow = () => levels[Math.min(reads++, levels.length - 1)];
    const ask = async () => { steps.push("ask"); if (answer === "deny") throw new YourComputerDeclined("no"); };
    const bind = async () => { steps.push("bind"); };
    return { steps, done: claimWithYourComputerConsent(askNow, ask, bind) };
  };

  it("never asks at Full access, before or after the wait", async () => {
    const { steps, done } = run([false, false]);
    await done;
    expect(steps).toEqual(["bind"]);
  });

  it("asks once, before the wait, below Full access", async () => {
    const { steps, done } = run([true, true]);
    await done;
    expect(steps).toEqual(["ask", "bind"]);
  });

  it("asks after the wait when the thread dropped to Ask while it waited", async () => {
    const { steps, done } = run([false, true]);
    await done;
    expect(steps).toEqual(["bind", "ask"]);
  });

  it("fails the claim when the person denies after the wait", async () => {
    const { steps, done } = run([false, true], "deny");
    await expect(done).rejects.toBeInstanceOf(YourComputerDeclined);
    expect(steps).toEqual(["bind", "ask"]);
  });
});
