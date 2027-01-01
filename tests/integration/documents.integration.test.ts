import { expect } from "vite-plus/test";
import { mappedTest } from "../base/mapped-test.ts";
import { takoForThisFile } from "../base/tako.ts";

const tako = takoForThisFile({ permissionMode: "full" });

mappedTest("T-L5", ["L6.1"], async (step) => {
  const { person } = tako;
  let found = "";
  const mia = await person.makesBot("Mia", {
    "Write a packing list": async (turn) => { await turn.uses("create_document", { title: "Packing", kind: "markdown", content: "- Tent" }); return "It is written."; },
    "What do we pack": async (turn) => { found = await turn.uses("list_documents", { id: await idOf() }); return "This much."; },
    "Add a lamp": async (turn) => { await turn.uses("update_document", { id: await idOf(), content: "- Tent\n- Stove\n- Lamp" }); return "Added."; },
  });
  const all = async () => (await person.asks<{ documents: { id: string; version: number; title: string }[] }>("GET", `/api/bots/${mia.id}/documents`)).documents;
  const idOf = async () => (await all())[0]!.id;
  const reads = async () => await person.asks<{ content: string; version: number }>("GET", `/api/bots/${mia.id}/documents/${await idOf()}`);
  await person.writes(mia, "Write a packing list");
  await person.seesTheEndOfTheTurn(mia, "It is written.");
  const opened = await reads();
  const saves = async (content: string, expectedVersion: number) => await person.asks("PATCH", `/api/bots/${mia.id}/documents/${await idOf()}`, { content, expectedVersion });
  await step("What the person changes in a bot's document is saved, and the bot works on from it", async () => {
    await saves("- Tent\n- Stove", opened.version);
    await person.writes(mia, "What do we pack");
    await person.seesTheEndOfTheTurn(mia, "This much.");
    expect(found).toContain("- Stove");
  });
  await step("A change from a version that is no longer the newest is refused, and the bot's newer words stay", async () => {
    const seen = (await reads()).version;
    await person.writes(mia, "Add a lamp");
    await person.sees(mia, "Added.");
    await person.isRefused("PATCH", `/api/bots/${mia.id}/documents/${await idOf()}`, { content: "- Nothing", expectedVersion: seen });
    expect((await reads()).content).toBe("- Tent\n- Stove\n- Lamp");
  });
});
