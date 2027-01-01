import { expect } from "vite-plus/test";
import type { WireBot } from "../../packages/shared/wire.ts";
import { HeldWork } from "../base/held-work.ts";
import { mappedTest } from "../base/mapped-test.ts";
import type { Turn } from "../base/pretend-ai.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "full" });
const textsOf = async (chat: WireBot) => (await tako.person.chatWith(chat)).filter(({ kind }) => kind === "text").map(({ role, text }) => `${role}: ${text}`);

mappedTest("T-C1", ["C1.1"], async (step) => {
  const { person } = tako, owl = new HeldWork("looking for the owl"), frog = new HeldWork("looking for the frog");
  let knows = "";
  const garden = await person.makesBot("Mia", {
    "Where is the owl": async () => { await owl.isHeldHere(); return "In the oak."; },
    "Where is the frog": async () => { await frog.isHeldHere(); return "In the pond."; },
    "What did I ask": async (turn) => { knows = turn.knows; return "You asked about one animal."; },
  });
  const pond = await person.opensANewChatWith(garden);

  await step("A bot works in two chats at the same time, and each answer lands in its own", async () => {
    await person.writesMeanwhile(garden, "Where is the owl?");
    await owl.hasBegun();
    await person.writesMeanwhile(pond, "Where is the frog?");
    await frog.hasBegun();
    frog.goesOn();
    await person.seesTheEndOfTheTurn(pond, "In the pond.");
    owl.goesOn();
    await person.seesTheEndOfTheTurn(garden, "In the oak.");
    expect((await textsOf(garden)).slice(-2)).toEqual(["user: Where is the owl?", "bot: In the oak."]);
    expect(await textsOf(pond)).toEqual(["user: Where is the frog?", "bot: In the pond."]);
  });
  await step("What was said in one the bot is not given in the other", async () => {
    await person.writesMeanwhile(garden, "What did I ask?");
    await person.sees(garden, "You asked about one animal.");
    expect(knows).toContain("Where is the owl?");
    expect(knows).not.toMatch(/frog|pond/);
  });
});

mappedTest("T-C2", ["C1.2"], async (step) => {
  const { person } = tako, tea = new HeldWork("making tea");
  const noa = await person.makesBot("Noa", {
    "Keep this": async () => "I keep it.",
    "Make tea": async () => { await tea.isHeldHere(); return "Here is your tea."; },
  });
  const note = await person.opensANewChatWith(noa), kitchen = await person.opensANewChatWith(noa), empty = await person.opensANewChatWith(noa);
  const keeps = async (chat: WireBot, name: string) => {
    const message = `Keep this ${name}\n${(await person.uploads(name, "text/plain", Buffer.from(name))).line}`;
    await person.writesMeanwhile(chat, message);
    await person.seesTheEndOfTheTurn(chat, "I keep it.");
    return message;
  };
  const secret = await keeps(note, "secret.txt");
  await keeps(noa, "recipe.txt");
  await person.writesMeanwhile(kitchen, "Make tea");
  await tea.hasBegun();
  const chats = async () => (await person.asks<{ bots: WireBot[] }>("GET", "/api/bots")).bots.find(({ id }) => id === noa.id)!.tasks!.map(({ threadId }) => threadId).toSorted();
  const library = async () => (await person.asks<{ things: { name?: string }[] }>("GET", `/api/bots/${noa.id}/sent`)).things.map(({ name }) => name);

  await step("Deleted, a conversation is gone with all that was said and sent in it, and the others stay", async () => {
    expect(await library()).toEqual(["recipe.txt", "secret.txt"]);
    expect(tako.store.holds(secret)).toBe(true);
    await person.asks("DELETE", `/api/bots/${noa.id}/tasks/${note.threadId}`);
    expect(await chats()).toEqual([noa.threadId, kitchen.threadId, empty.threadId].toSorted());
    expect(tako.store.holds(secret)).toBe(false);
    expect(await library()).toEqual(["recipe.txt"]);
    expect(await textsOf(noa)).toContain("bot: I keep it.");
  });
  await step("One in which the bot works stays, also when all are deleted, and the person is told which one", async () => {
    await person.isRefused("DELETE", `/api/bots/${noa.id}/tasks/${kitchen.threadId}`);
    const { deleted, refused } = await person.asks<{ deleted: string[]; refused: { threadId: string; reason: string }[] }>("POST", `/api/bots/${noa.id}/tasks/delete`, { threadIds: await chats() });
    expect(deleted.toSorted()).toEqual([noa.threadId, empty.threadId].toSorted());
    expect(refused).toEqual([{ threadId: kitchen.threadId, reason: "busy" }]);
    expect(await chats()).toEqual([kitchen.threadId]);
    tea.goesOn();
    await person.sees(kitchen, "Here is your tea.");
  });
});

mappedTest("T-A19", ["A12.2"], async (step) => {
  const { person } = tako;
  let found = "";
  const searches = (answer: string) => async (turn: Turn) => {
    found = await turn.uses("session_search", { bot: "Vera", query: "lighthouse" });
    return answer;
  };
  const vera = await person.makesBot("Vera", { "The lighthouse key": async () => "I keep it to myself." });
  const otto = await person.makesBot("Otto", { "Look for the lighthouse": searches("I can't look there."), "Look once more": searches("I looked again.") });
  await person.writes(vera, "The lighthouse key lies under the third step");
  await person.seesTheEndOfTheTurn(vera, "I keep it to myself.");

  await step("A bot that may not read other chats finds nothing of another bot's chat", async () => {
    await person.letsItReadOtherChats(otto, false);
    await person.writes(otto, "Look for the lighthouse");
    await person.seesTheEndOfTheTurn(otto, "I can't look there.");
    expect(found).not.toContain("third step");
  });
  await step("Once it may, it finds it", async () => {
    await person.letsItReadOtherChats(otto, true);
    await person.writes(otto, "Look once more");
    await person.seesTheEndOfTheTurn(otto, "I looked again.");
    expect(found).toContain("third step");
  });
});
