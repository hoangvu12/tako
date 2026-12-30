import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import type { Turn } from "../base/pretend-ai.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "full" });

const GARDEN = "Garden: the frogs move in when May comes.", PARTY = "Party: the cake is a secret.", TRAINS = "Takes the night train to work.";

function looksForWhatItKnows(query: string) {
  const seen = { given: "", found: "" };
  const looks = (answer: string) => async (turn: Turn) => {
    seen.given = turn.knows;
    seen.found = await turn.uses("recall_memory", { query });
    return answer;
  };
  return { seen, looks };
}

mappedTest("T-E1", ["E1.1"], async (step) => {
  const { person } = tako, { seen, looks } = looksForWhatItKnows("frogs garden");
  const ivy = await person.makesBot("Ivy", {
    "We are putting in a pond": async (turn) => {
      await turn.uses("memory_update", { action: "write", type: "workstream", meta: { name: "Garden" }, fact: GARDEN });
      return "A fine plan.";
    },
    "Good morning": looks("Good morning to you."),
    "Good evening": looks("Good evening to you."),
    "Good night": looks("Good night to you."),
  });
  await person.writes(ivy, "We are putting in a pond");
  await person.sees(ivy, "A fine plan.");

  await step("What a bot saved in one chat it knows in a new one, also after Tako was off", async () => {
    const newChat = await person.opensANewChatWith(ivy);
    await person.writes(newChat, "Good morning");
    await person.seesTheEndOfTheTurn(newChat, "Good morning to you.");
    expect(seen).toEqual({ given: expect.stringContaining(GARDEN), found: expect.stringContaining(GARDEN) });
    await tako.isSwitchedOffAndOn();
    const chatAfterwards = await person.opensANewChatWith(ivy);
    await person.writes(chatAfterwards, "Good evening");
    await person.sees(chatAfterwards, "Good evening to you.");
    expect(seen).toEqual({ given: expect.stringContaining(GARDEN), found: expect.stringContaining(GARDEN) });
  });

  await step("Once the person makes it forget, nothing holds it from the next message on, and the bot finds it no more", async () => {
    await person.makesItForget(ivy, GARDEN);
    const lastChat = await person.opensANewChatWith(ivy);
    await person.writes(lastChat, "Good night");
    await person.sees(lastChat, "Good night to you.");
    expect(seen).toEqual({ given: expect.not.stringContaining("frogs"), found: expect.stringContaining("Nothing in memory matches") });
  });
});

mappedTest("T-E1", ["E1.2"], async (step) => {
  const { person } = tako, { seen, looks } = looksForWhatItKnows("cake party");
  const uma = await person.makesBot("Uma", {
    "We plan a party": async (turn) => {
      await turn.uses("memory_update", { action: "write", type: "workstream", meta: { name: "Party" }, fact: PARTY });
      await turn.uses("memory_update", { action: "write", type: "user_profile", fact: TRAINS });
      return "I look forward to it.";
    },
    "Good morning": looks("Good morning to you."),
  });
  const otto = await person.makesBot("Otto", { "Good morning": looks("Good morning to you.") });
  await person.writes(uma, "We plan a party");
  await person.sees(uma, "I look forward to it.");
  await person.writes(otto, "Good morning");
  await person.sees(otto, "Good morning to you.");

  await step("What one bot saved for itself reaches no other bot, not in what that one is given and not by searching", async () => {
    expect(seen).toEqual({ given: expect.not.stringContaining("cake is a secret"), found: expect.not.stringContaining("cake is a secret") });
  });

  await step("What is saved about the person reaches every bot", async () => {
    expect(seen.given).toContain(TRAINS);
  });
});
