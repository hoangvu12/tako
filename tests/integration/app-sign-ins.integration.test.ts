import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import type { Turn } from "../base/pretend-ai.ts";
import { PretendApp } from "../base/pretend-app.ts";
import { takoForThisFile } from "../base/tako.ts";

const notes = new PretendApp("notes", { read_notes: "reads" });
const tako = takoForThisFile({ permissionMode: "full", offers: notes });

mappedTest("T-H2", ["H1.3"], async (step) => {
  const { person } = tako;

  await step("A wrong key connects nothing, the right one does", async () => {
    const connects = ["POST", "/api/connectors/apps/notes/key"] as const;
    expect(await person.isRefused(...connects, { values: { secret_text: "a wrong key" } })).toContain("does not know this key");
    expect(await person.appAccounts()).toEqual([]);
    await person.asks(...connects, { values: { secret_text: notes.keyOf("bob") } });
    expect(await person.appAccounts()).toMatchObject([{ identity: "bob@example.com" }]);
  });

  await step("An answer that belongs to another sign-in connects nothing", async () => {
    const first = await person.startsSigningInTo(notes), second = await person.startsSigningInTo(notes);
    expect(await person.isRefused("POST", `/api/connectors/sign-ins/${second.handle}`, { address: notes.signsIn("ada", first.url) })).toContain("another sign-in");
    expect(await person.appAccounts()).toHaveLength(1);
    await person.asks("POST", `/api/connectors/sign-ins/${second.handle}`, { address: notes.signsIn("ada", second.url) });
    expect(await person.appAccounts()).toMatchObject([{ identity: "bob@example.com" }, { identity: "ada@example.com" }]);
  });
});

mappedTest("T-H2", ["H1.2"], async (step) => {
  const { person } = tako;
  for (const { id } of await person.appAccounts()) await person.asks("DELETE", `/api/connectors/accounts/${id}`);
  await person.signsInTo(notes, "ada");
  let said = "";
  const readsTheNotes = async (turn: Turn) => {
    said = await turn.uses("run_app_action", { app: "notes", action: "read_notes", input: {} });
    return said.includes("read_notes") ? "I read them." : "I can't read them.";
  };
  const mia = await person.makesBot("Mia", { "Read my notes": readsTheNotes, "connected": readsTheNotes });
  const readByAda = { account: "ada", tool: "read_notes", input: {} };

  await step("A sign-in that the app no longer takes is renewed without the person", async () => {
    notes.endsTheSignInOf("ada", { mayRenew: true });
    await person.writes(mia, "Read my notes");
    await person.sees(mia, "I read them.");
    expect(notes.got).toEqual([readByAda]);
  });

  await step("One the app does not renew is shown as signed out, the bot is told, and it goes on by itself after a new sign-in", async () => {
    notes.endsTheSignInOf("ada", { mayRenew: false });
    await person.writes(mia, "Read my notes");
    await person.sees(mia, "I can't read them.");
    expect(said).toContain("signed out");
    const [signedOut] = await person.appAccounts();
    expect(signedOut).toMatchObject({ identity: "ada@example.com", needsReconnect: true });
    await person.signsInTo(notes, "ada", signedOut);
    await person.sees(mia, "I read them.", 2);
    expect(notes.got).toEqual([readByAda, readByAda]);
  });
});
