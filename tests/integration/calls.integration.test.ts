import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import type { Answers } from "../base/pretend-ai.ts";
import { PretendService } from "../base/pretend-service.ts";
import { PretendVoiceService } from "../base/pretend-voice-service.ts";
import { takoForThisFile } from "../base/tako.ts";

const voice = new PretendVoiceService();
const tako = takoForThisFile({ permissionMode: "full", voiceService: voice }, async ({ person }) => { await person.choosesTheVoiceService("deepgram", "pretend-voice-key"); });
const THE_CALL_IS_OVER = "Write one short message in the chat only when something is owed";
const ASKS = "Yes or no?", ASKS_AGAIN = "Was that a yes or a no?";

const callsABot = async (name: string, answers: Answers) => {
  const bot = await tako.person.makesBot(name, { ...answers, [THE_CALL_IS_OVER]: async () => "" });
  voice.aloud.length = 0;
  return { bot, call: await tako.person.calls(bot) };
};

mappedTest("T-K1", ["K1.1"], async (step) => {
  const { person } = tako, post = new PretendService("lamps", { look_at_lamps: "reads" });
  await person.adds(post);
  const { bot: mia, call } = await callsABot("Mia", {
    "Count the lamps": async (turn) => {
      await turn.uses("look_at_lamps", { text: "all" });
      return "There are nine lamps.";
    },
  });

  await step("Words go both ways, and what the bot says is heard", async () => {
    voice.says("Hello, what can I do?");
    await call.shows("bot", "Hello, what can I do?");
    expect(call.hasSounded).toBe(true);
  });
  await step("A job given on the call is really done, and its result is said on the call", async () => {
    await voice.hears("How many lamps have we got", "Count the lamps");
    await call.shows("person", "How many lamps have we got");
    await voice.isAskedToSay("There are nine lamps.");
    await call.shows("bot", "There are nine lamps.");
    expect(post.got).toHaveLength(1);
  });
  await step("Afterwards the chat has the call, the job and the whole result", async () => {
    await call.isHungUp();
    const chat = await person.chatWith(mia);
    expect(chat.filter(({ call: ended }) => ended)).toEqual([expect.objectContaining({ call: expect.objectContaining({ botId: mia.id, endReason: "hung-up" }) })]);
    expect(chat.filter(({ role, text }) => role === "user" && text === "Count the lamps")).toHaveLength(1);
    expect(await person.hasHeard(mia, "There are nine lamps.")).toHaveLength(1);
  });
});

mappedTest("T-K3", ["K1.3-yes"], async (step) => {
  const { person } = tako, post = new PretendService("parcels", { send_parcel: "changes" });
  await person.adds(post);
  await person.choosesMode("supervised");
  const { bot: rex, call } = await callsABot("Rex", {
    "Send the parcel": async (turn) => {
      for (const to of ["Ann", "Bob"]) await turn.uses("send_parcel", { to });
      return "Both are on their way.";
    },
    "Look up the station": async () => "It is by the river.",
  });

  await step("A yes said before the question was heard allows nothing, and neither does the bot's own voice from the speaker", async () => {
    voice.speaksFor(2);
    await voice.hears("Send the parcel");
    await voice.isAskedToSay(ASKS);
    voice.speaksFor(0.02);
    await voice.hears("Yes");
    await voice.isAskedToSay(ASKS_AGAIN);
    expect(post.got).toEqual([]);
  });
  await step("A yes that is meant for something else allows nothing", async () => {
    await voice.hasFallenSilent();
    await voice.hears("Yes, that is the station I mean", "Look up the station");
    await person.seesItWait("Look up the station");
    expect((await person.isAskedOnACard(rex)).answered).toBeUndefined();
    expect(post.got).toEqual([]);
  });
  await step("A clear yes to the question allows this one step", async () => {
    const first = await person.isAskedOnACard(rex);
    await voice.hears("Yes");
    await person.isAskedOnACard(rex, first);
    expect(post.got).toEqual([{ tool: "send_parcel", input: { to: "Ann" } }]);
    await call.isHungUp();
    await person.stops(rex);
  });
});

mappedTest("T-K3", ["K1.3-stop"], async (step) => {
  const { person } = tako, heard: string[] = [];
  await person.choosesMode("auto");
  const { bot: noa, call } = await callsABot("Noa", {
    "Find me a boat": async (turn) => {
      heard.push(await turn.uses("ask_user", { questions: [{ question: "Which boat?", options: [{ label: "The early one" }, { label: "The late one" }] }] }));
      return "I go on with the boat.";
    },
    "Are you there": async () => "I am here.",
  });

  await step("Stop ends the bot's work, and is not taken for the answer to its question", async () => {
    await voice.hears("Find me a boat");
    await voice.isAskedToSay("Which boat?");
    await voice.hears("Stop");
    await person.writes(noa, "Are you there");
    await person.sees(noa, "I am here.");
    expect(heard).toEqual([]);
    expect(await person.hasHeard(noa, "I go on with the boat.")).toEqual([]);
    await call.isHungUp();
  });
});

mappedTest("T-K3", ["K1.3-buying"], async (step) => {
  const { person } = tako;
  await person.choosesMode("supervised");
  const { bot: leo, call } = await callsABot("Leo", {
    "Buy the tea": async (turn) => {
      const said = await turn.uses("confirm_purchase", { summary: { merchant: "Shop", items: [{ name: "Tea", quantity: 1 }], total: "$5.00" } });
      return said.startsWith("Tako did not buy this") ? "I could not buy the tea." : "I may buy the tea.";
    },
  });

  await step("A purchase can't be allowed by voice", async () => {
    await voice.hears("Buy the tea");
    await voice.isAskedToSay("This one needs a look on screen");
    await voice.hears("Yes");
    const card = await person.isAskedOnACard(leo);
    await call.isHungUp();
    await person.saysNo(leo, card);
    await person.sees(leo, "I could not buy the tea.");
    expect(await person.hasHeard(leo, "I may buy the tea.")).toEqual([]);
  });
});
