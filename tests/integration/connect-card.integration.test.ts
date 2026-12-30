import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import type { Turn } from "../base/pretend-ai.ts";
import { PretendApp } from "../base/pretend-app.ts";
import { takoForThisFile } from "../base/tako.ts";

const notes = new PretendApp("notes", { write_note: "changes" });
const tako = takoForThisFile({ permissionMode: "full", offers: notes });

mappedTest("T-H1", ["H1.1"], async (step) => {
  const { person } = tako;
  const asksForTheApp = async (turn: Turn) => {
    await turn.uses("connect_apps", { apps: [{ app: "notes", reason: "To write your note." }] });
    return "Please connect your notes.";
  };
  const writesTheNote = async (turn: Turn) => {
    const said = await turn.uses("run_app_action", { app: "notes", action: "write_note", input: { text: "Buy milk" } });
    return said.includes("write_note") ? "I wrote it down." : "I can't write it down.";
  };
  const mia = await person.makesBot("Mia", { "Write down: buy milk": asksForTheApp, "connected notes": writesTheNote });
  const connectCards = async () => (await person.chatWith(mia)).flatMap(({ connector }) => connector ?? []);

  await step("A bot that needs an app shows a card to connect it, and waits", async () => {
    await person.writes(mia, "Write down: buy milk");
    await person.seesTheEndOfTheTurn(mia, "Please connect your notes.");
    expect(await connectCards()).toMatchObject([{ slug: "notes", status: "required", reason: "To write your note." }]);
    expect(notes.got).toEqual([]);
  });

  await step("Once the person has signed in, the bot goes on by itself and uses the app once", async () => {
    await person.signsInTo(notes, "ada");
    await person.sees(mia, "I wrote it down.");
    expect(await connectCards()).toMatchObject([{ slug: "notes", status: "connected", connectedAs: "ada@example.com" }]);
    expect(notes.got).toEqual([{ account: "ada", tool: "write_note", input: { text: "Buy milk" } }]);
  });
});
