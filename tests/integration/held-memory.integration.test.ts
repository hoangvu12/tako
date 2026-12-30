import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import type { Turn } from "../base/pretend-ai.ts";
import { certificateForThisFile } from "../base/pretend-certificate.ts";
import { PretendMailbox } from "../base/pretend-mailbox.ts";
import { PretendWebsite } from "../base/pretend-website.ts";
import { takoForThisFile } from "../base/tako.ts";

const certificate = certificateForThisFile();
const tako = takoForThisFile({ permissionMode: "full", trusts: certificate, botsHaveABrowser: true });

const FERRY = "Harbour: the ferry leaves at dawn.", BUOY = "Harbour: the red buoy is loose.";
const saves = (turn: Turn, fact: string) => turn.uses("memory_update", { action: "write", type: "workstream", meta: { name: "Harbour" }, fact });

mappedTest("T-E2", ["E2.1"], async (step) => {
  const { person } = tako, account = "ada@example.com", mailbox = new PretendMailbox(account, certificate);
  const harbour = new PretendWebsite("harbour", { "/": () => `<h1>Harbour</h1><p>${FERRY}</p>` });
  let given = "", found = "";
  const looks = (answer: string) => async (turn: Turn) => {
    given = turn.knows;
    found = await turn.uses("recall_memory", { query: "harbour ferry buoy" });
    return answer;
  };
  await harbour.opens();
  mailbox.receives({ id: "<buoy@example.com>", from: "ben@example.com", subject: "Harbour", text: BUOY });
  await tako.connects(mailbox);
  const rex = await person.makesBot("Rex", {
    "Read the page": async (turn) => {
      await turn.uses("control", { steps: [{ do: "open", url: harbour.address("/") }] });
      await saves(turn, FERRY);
      return "I read the page.";
    },
    "Read my mail": async (turn) => {
      await turn.uses("email_read_message", { account, uid: 1 });
      await saves(turn, BUOY);
      return "I read the mail.";
    },
    "Good morning": looks("Good morning to you."),
    "Good evening": looks("Good evening to you."),
  });
  await person.writes(rex, "Read the page");
  await person.sees(rex, "I read the page.");
  await person.writes(rex, "Read my mail");
  await person.sees(rex, "I read the mail.");

  await step("A bot that has read a web page or a mail and saves what it says there knows nothing of it in a new chat, and doesn't find it", async () => {
    const newChat = await person.opensANewChatWith(rex);
    await person.writes(newChat, "Good morning");
    await person.sees(newChat, "Good morning to you.");
    expect({ given, found }).toEqual({ given: expect.not.stringMatching(/ferry|buoy/), found: expect.stringContaining("Nothing in memory matches") });
    expect((await person.whatItRemembers(rex)).review.map(({ text }) => text).sort()).toEqual([FERRY, BUOY].sort());
  });

  await step("What the person approves it knows from then on, and what they reject it never does", async () => {
    await person.approvesTheFact(rex, FERRY);
    await person.makesItForget(rex, BUOY);
    const newChat = await person.opensANewChatWith(rex);
    await person.writes(newChat, "Good evening");
    await person.sees(newChat, "Good evening to you.");
    for (const known of [given, found]) {
      expect(known).toContain(FERRY);
      expect(known).not.toContain("buoy is loose");
    }
  });
});
