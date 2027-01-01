import { expect } from "vite-plus/test";
import type { WireBot } from "../../packages/shared/wire.ts";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const MINUTE = 60_000;
let desk: WireBot, press: WireBot;
const tako = takoForThisFile({ permissionMode: "auto" }, async ({ person, oldChatBetweenBots: old }) => {
  desk = await person.makesBot("Desk", {
    "The path is raked": async () => "Good, the path.",
    "The fence is mended": async () => "Good, the fence.",
    "The roof is swept": async () => "Good, the roof.",
    "That was all": async () => "That is all.",
  });
  const tells = (message: string) => async (turn: { uses(tool: string, input: Record<string, unknown>): Promise<string> }) => {
    await turn.uses("message_bot", { bot: desk.id, message, act: true });
    return "I told Desk.";
  };
  press = await person.makesBot("Press", { "Mend the fence": tells("The fence is mended"), "Sweep the roof": tells("The roof is swept"), "Is that all": tells("That was all") });
  await tako.isSwitchedOffAndOn(() => old.isLeftBy(desk, press, [
    { asks: "Paint the gate", state: "answered", answer: "The gate is green" },
    { asks: "Rake the path", state: "answered, not read yet", answer: "The path is raked" },
    { asks: "Mend the fence", state: "not begun" },
    { asks: "Sweep the roof", state: "begun" },
  ]));
});

mappedTest("T-D11", ["D7.13"], async (step) => {
  const { person, clock, oldChatBetweenBots: old } = tako;
  await step("Work that was still open between them is finished, and an answer nobody had read arrives, once", async () => {
    const answers = ["Good, the path.", "Good, the fence.", "Good, the roof."];
    for (const answer of answers) await person.sees(desk, answer);
    await person.waitsUntilFree(press);
    await tako.isSwitchedOffAndOn();
    await clock.goesOnTo(clock.now() + MINUTE);
    await person.writes(press, "Is that all");
    await person.sees(desk, "That is all.");
    for (const answer of answers) expect(await person.hasHeard(desk, answer)).toHaveLength(1);
  });

  await step("Their old chat stands among the archived ones with every word and its old date, search finds it, and the old line opens it", async () => {
    const { bots } = await person.asks<{ bots: WireBot[] }>("GET", "/api/bots?messages=0");
    const chats = bots.find(({ id }) => id === press.id)!.tasks!;
    expect(chats.find(({ threadId }) => threadId === old.threadId)).toMatchObject({ title: "Earlier with @Desk", updatedAt: old.at, archivedAt: expect.any(Number) });
    expect((await person.wholeChat(old.threadId)).messages.map(({ text }) => text)).toEqual(expect.arrayContaining(["Paint the gate", "The gate is green", "Rake the path", "The path is raked"]));
    const { hits } = await person.asks<{ hits: { threadId: string }[] }>("GET", "/api/search?q=gate%20is%20green");
    expect(hits.map(({ threadId }) => threadId)).toEqual([old.threadId]);
    const line = (await person.chatWith(desk)).find(({ toBot }) => toBot?.text === "Paint the gate");
    expect(line!.toBot).toMatchObject({ to: { name: "Press" }, state: "answered", threadId: old.threadId });
  });
});
