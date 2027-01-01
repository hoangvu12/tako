import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { AiFails } from "../base/pretend-ai.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "auto" });
const DONE = 0, FAILED = 1, THE_PERSON_IS_NEEDED = 3;

mappedTest("T-S8", ["S5.2"], async (step) => {
  const { person } = tako;
  let times = 0;
  const mia = await person.makesBot("Mia", {
    "Count the boats": async () => "Four boats.",
    "Count the stars": async () => { throw new AiFails("The sky is closed"); },
    "Find me a seat": async (turn) => {
      await turn.uses("ask_user", { questions: [{ question: "Which seat?", options: [{ label: "By the window" }, { label: "By the door" }] }] });
      return "I go on with the seat.";
    },
    "Feed the cat": async () => { times += 1; return "The cat is fed."; },
  });

  await step("It is told the truth: done with the answer, failed, or that the person is needed", async () => {
    const [done, failed, needed] = await Promise.all(["Count the boats", "Count the stars", "Find me a seat"].map((words) => tako.runsAScript("run", "Mia", words)));
    expect(done).toMatchObject({ code: DONE, said: { reply: { text: "Four boats." } } });
    expect(failed!.code).toBe(FAILED);
    expect(needed!.code).toBe(THE_PERSON_IS_NEEDED);
  });
  await step("The same message sent twice stands there once", async () => {
    const sends = async () => await tako.runsAScript("send", "Feed the cat", "--thread", mia.threadId, "--send-id", "cat-of-this-morning");
    const answers = [await sends(), await sends()];
    expect(answers.map(({ code, said }) => said.error ?? code)).toEqual([DONE, DONE]);
    await person.seesTheEndOfTheTurn(mia, "The cat is fed.");
    expect((await person.chatWith(mia)).filter(({ role, text }) => role === "user" && text === "Feed the cat")).toHaveLength(1);
    expect(times).toBe(1);
  });
});
