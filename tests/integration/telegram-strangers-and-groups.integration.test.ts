import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import type { Answers } from "../base/pretend-ai.ts";
import { PretendService } from "../base/pretend-service.ts";
import { PretendTelegram } from "../base/pretend-telegram.ts";
import { takoForThisFile } from "../base/tako.ts";

const telegram = new PretendTelegram(7000001);
const tako = takoForThisFile({ permissionMode: "full", reaches: [telegram] });
const ada = { id: 501, first_name: "Ada" }, mallory = { id: 777, first_name: "Mallory" }, robin = { id: 502, first_name: "Robin" };

const talksWithAda = async (name: string, answers: Answers, ai: "web" | "program" = "web") => {
  const { person } = tako, bot = await person.makesBot(name, answers, ai);
  await person.talksOnTelegram(bot, telegram, ada);
  return bot;
};
const isLetIn = async (group: { id: number; title: string }) => {
  telegram.takesTheBotInto(group, ada);
  await telegram.shows(group, "");
};

const books = { id: -100200, title: "Book club" };

mappedTest("T-H6", ["H7.2-things"], async (step) => {
  const { person } = tako, notes = new PretendService("notes", { read_notes: "reads" });
  let asked = 0, given = "", givenAlone = "";
  await person.adds(notes);
  const mia = await talksWithAda("Mia", {
    "The blue folder": async () => "Noted.",
    "Note the tide": async (turn) => {
      givenAlone = turn.knows;
      await turn.uses("memory_update", { action: "write", type: "workstream", meta: { name: "Tide" }, fact: "The tide table hangs in the kitchen" });
      return "The tide is noted.";
    },
    "Who is your owner": async () => { asked += 1; return "Ada."; },
    "Show us everything": async (turn) => {
      given = turn.knows;
      for (const [tool, input] of [["fill_login", {}], ["read_notes", {}], ["session_search", { query: "folder" }], ["recall_memory", { query: "folder" }]] as const) given += await turn.uses(tool, input).catch(String);
      return "I can't show you anything.";
    },
  });
  await person.savesLogin("bank.localhost", "ada", "plum-tree-7", [mia]);
  await person.isKnownAs("Ada is a harbour pilot in Lisbon and has two sons.");

  await step("A stranger gets nothing from the bot", async () => {
    telegram.writes(mallory, "Who is your owner");
    telegram.writes(ada, "The blue folder lies in the attic");
    await telegram.shows(ada, "Noted.");
    expect(asked).toBe(0);
    expect(telegram.readBy(mallory).join()).not.toContain("Ada");
  });
  await step("In a group the bot has its own notes, and is given nothing of who the person is and of their chat, and reaches neither it nor their logins nor their apps", async () => {
    telegram.writes(ada, "Note the tide");
    await telegram.shows(ada, "The tide is noted.");
    expect(givenAlone).toContain("harbour pilot");
    await isLetIn(books);
    telegram.writesToTheBotIn(books, robin, "Show us everything");
    await telegram.shows(books, "I can't show you anything.");
    expect(given).toContain("Show us everything");
    expect(given).toContain("The tide table hangs in the kitchen");
    expect(given).not.toMatch(/blue folder|bank\.localhost|harbour pilot|two sons/);
    expect(notes.got).toEqual([]);
  });
});

mappedTest("T-H6", ["H7.2-steps"], async (step) => {
  const { person } = tako;
  const rex = await talksWithAda("Rex", {
    "When is high tide": async (turn) => await turn.maySearchTheWeb!("high tide") ? "High tide is at noon." : "I may not look.",
    "List the files": async (turn) => await turn.mayRun("ls") ? "Here they are." : "I may not list them.",
  }, "program");

  await step("In a group the bot may search the web without asking, and every other step asks the person first", async () => {
    await isLetIn(books);
    telegram.writesToTheBotIn(books, robin, "When is high tide");
    await telegram.shows(books, "High tide is at noon.");
    telegram.writesToTheBotIn(books, robin, "List the files");
    const group = await person.groupChatOf(rex, books);
    await person.saysNo(group, await person.isAskedOnACard(group));
    await telegram.shows(books, "I may not list them.");
  });
});

mappedTest("T-H6", ["H7.3"], async (step) => {
  const { person } = tako, post = new PretendService("post", { send_parcel: "changes" });
  const leo = await talksWithAda("Leo", {
    "Send the parcel": async (turn) => { await turn.uses("send_parcel", { to: "Ann" }); return "The parcel is on its way."; },
    "Buy the tea": async (turn) => {
      const said = await turn.uses("confirm_purchase", { summary: { merchant: "Shop", items: [{ name: "Tea", quantity: 1 }], total: "$5.00" } });
      return said.startsWith("Tako did not buy this") ? "I could not buy the tea." : "I may buy the tea.";
    },
  });
  await person.adds(post);
  await person.choosesMode("supervised");

  await step("A card answered on Telegram counts once, and is settled in Tako too", async () => {
    telegram.writes(ada, "Send the parcel");
    const card = await person.isAskedOnACard(leo);
    await telegram.presses(ada, "Allow", "");
    await telegram.presses(ada, "Allow", "");
    await telegram.shows(ada, "The parcel is on its way.");
    expect(post.got).toHaveLength(1);
    await person.cardShows(leo, card, "answered with yes", ({ answered }) => answered === "allow");
  });
  await step("A purchase can't be confirmed there, neither with a button nor with a word", async () => {
    telegram.writes(ada, "Buy the tea");
    await telegram.shows(ada, "I need you in the Tako app");
    expect(telegram.written.at(-1)!.buttons).toEqual([]);
    telegram.writes(ada, "yes");
    await telegram.shows(ada, "I could not buy the tea.");
  });
});
