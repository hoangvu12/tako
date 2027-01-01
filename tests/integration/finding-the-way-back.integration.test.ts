import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "auto" });
const ONE_PAGE = 2;

mappedTest("T-A18", ["A12.1"], async (step) => {
  const { person } = tako;
  const mia = await person.makesBot("Mia", {
    "Where is the lighthouse key": async () => "Under the marigold pot.",
    "Good night": async () => "Sleep well.",
    "Good morning": async () => "Good morning to you.",
  });
  await person.writes(mia, "Where is the lighthouse key");
  const { id } = await person.sees(mia, "Under the marigold pot.");
  await person.writes(mia, "Good night");
  await person.sees(mia, "Sleep well.");
  const today = await person.opensANewChatWith(mia);
  await person.writes(today, "Good morning");
  await person.sees(today, "Good morning to you.");

  await step("The hit names the chat and the message, and the chat opens there although that part was not loaded", async () => {
    const hits = await person.searches("marigold");
    expect(hits).toMatchObject([{ botId: mia.id, threadId: mia.threadId, messageId: id }]);
    expect((await person.newestMessagesOf(mia, ONE_PAGE)).map((message) => message.id)).not.toContain(id);
    expect((await person.opensTheChatAt(hits[0]!, ONE_PAGE)).map((message) => message.id)).toContain(id);
  });
});

mappedTest("T-D7", ["D6.1", "F7.2"], async (step) => {
  const { person } = tako, heard: string[] = [];
  const noa = await person.makesBot("Noa", {
    "Find me a boat": async (turn) => {
      heard.push(await turn.uses("ask_user", { questions: [{ question: "Which boat?", options: [{ label: "The early one" }, { label: "The late one" }] }] }));
      return "I go on with the boat.";
    },
    "Good morning": async () => "Good morning to you.",
  });
  const asking = await person.opensANewChatWith(noa), other = await person.opensANewChatWith(noa);
  await person.writes(other, "Good morning");
  await person.sees(other, "Good morning to you.");
  await person.writes(asking, "Find me a boat");
  await person.isAskedOnACard(asking);

  await step("It stands under Needs you with the chat in which it asked", async () => {
    expect(await person.needsYou()).toMatchObject([{ botId: noa.id, threadId: asking.threadId }]);
  });
  await step("Answered in the inbox, the bot goes on in that chat, and nothing waits any more", async () => {
    const row = await person.findsInTheInbox("needs-you", "Which boat?");
    await person.answersFromTheInbox(row, "The late one");
    await person.sees(asking, "I go on with the boat.");
    expect(heard).toEqual([expect.stringContaining("The late one")]);
    expect(await person.inboxUnder("needs-you")).toEqual([]);
    expect(await person.needsYou()).toEqual([]);
  });
});
