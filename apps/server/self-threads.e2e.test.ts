import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { launchVerificationServer, runControlDusk } from "../../scripts/control-dusk.ts";
import { request } from "../../scripts/mcp-server.ts";


it("opens threads from a hand-off and from a thread it opened, and refuses the fourth level below the room", async () => {
  const session = await launchVerificationServer(process.env, undefined, undefined, undefined, { scripted: true });
  const cli = (...args: string[]) => runControlDusk(args, { env: { DUSK_URL: session.info.url } }) as Promise<any>;
  const api = (path: string, body?: unknown, method = "POST") =>
    request(path, body === undefined ? {} : { method, body: JSON.stringify(body) }, session.info.url) as Promise<any>;
  try {
    const sources = [(await cli("new-bot", "--name", "Asker")).bot, (await cli("new-bot", "--name", "Books")).bot];
    const room = (await cli("new-channel", "--name", "Ledgers", "--members", sources.map((bot) => bot.id).join(","))).channel;
    const [asker, books] = room.memberIds.map((id: string) => ({ id }));
    const planPath = join(session.info.dataDir, "room-plan.json");
    const open = (title: string, message: string, expectError = false) => ({ tool: "start_thread", arguments: { title, message }, expectError });
    writeFileSync(planPath, JSON.stringify({
      [asker.id]: { script: [
        { key: "J1", match: ["J1-JOB"], steps: [{ arguments: { bot_ids: [books.id], message: "J1-ASK: check each ledger, one thread per ledger" } }], reply: "J1: asked Books." },
        { key: "J1-DONE", match: ["A room request you sent ended.", "J1-ASK: opened"], reply: "J1-DONE: Books checked the ledgers." },
        { key: "PASS-NEST", match: ["NEST-1"], reply: "Books has this one." },
      ] },
      [books.id]: { script: [
        { key: "J1-ASK", match: ["J1-ASK"], steps: [open("Ledger 1", "J1-SELF: check ledger 1")], reply: "J1-ASK: opened a thread for ledger 1." },
        { key: "J1-SELF", match: ["J1-SELF"], reply: "Ledger 1 balances." },
        { key: "NEST-1", match: ["NEST-1"], steps: [open("Ledger A", "NEST-2: go one level down")], reply: "Opened the next level." },
        { key: "NEST-2", match: ["NEST-2"], steps: [open("Ledger A.1", "NEST-3: go one level down")], reply: "Opened the next level." },
        { key: "NEST-3", match: ["NEST-3"], steps: [open("Ledger A.1.1", "NEST-4: go one level down")], reply: "Opened the next level." },
        { key: "NEST-4", match: ["NEST-4"], steps: [open("Ledger A.1.1.1", "NEST-5: go one level down", true)], reply: "Deepest level: did the work here." },
        { key: "BACK", match: ["finished [thread id:"], repeat: true, reply: "Read a thread's result." },
        { key: "PASS-J1", match: ["J1-JOB"], reply: "Asker has this one." },
      ] },
    }));
    const evidence = (): any[] => existsSync(`${planPath}.evidence.jsonl`)
      ? readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
    const result = (key: string) => evidence().find((turn) => turn.planKey === key)?.evidence.find((entry: any) => entry.step?.tool === "start_thread")?.response?.result;
    const text = (key: string) => (result(key)?.content ?? []).map((part: any) => part.text).join("\n");
    const tasks = async () => (await api("/api/bots", undefined, "GET")).bots.find((bot: any) => bot.id === books.id).tasks as any[];
    const titled = async (title: string) => (await tasks()).find((task) => task.title === title);

    await cli("send-channel", "--channel", room.id, "--text", "@Asker J1-JOB: have Books check the ledgers");
    await expect.poll(() => evidence().some((turn) => turn.planKey === "J1-SELF"), { timeout: 30_000 }).toBe(true);
    expect(result("J1-ASK").isError).toBeFalsy();
    expect(text("J1-ASK")).toMatch(/^Opened thread #Ledger 1 on yourself/);
    expect(await titled("Ledger 1")).toMatchObject({ background: true, openedBy: { botId: books.id } });
    await expect.poll(async () => ((await api(`/api/threads/${room.activeTaskId}/messages?limit=200`, undefined, "GET")).messages as any[])
      .some((line) => String(line.text).includes("#Ledger 1 finished")), { timeout: 30_000 }).toBe(true);

    await cli("wait", "--channel", room.id, "--timeout", "60");
    await cli("send-channel", "--channel", room.id, "--text", "@Books NEST-1: split the ledgers as deep as you can");
    await expect.poll(() => evidence().some((turn) => turn.planKey === "NEST-4"), { timeout: 60_000 }).toBe(true);
    expect(result("NEST-4").isError).toBe(true);
    expect(text("NEST-4")).toContain("This thread is 3 levels below a top-level conversation, as deep as threads go: it can't open threads of its own.");
    const levelA = await titled("Ledger A"), levelA1 = await titled("Ledger A.1"), levelA11 = await titled("Ledger A.1.1");
    expect(levelA).toMatchObject({ openedBy: { botId: books.id, threadId: room.activeTaskId } });
    expect(levelA1).toMatchObject({ openedBy: { threadId: levelA.threadId } });
    expect(levelA11).toMatchObject({ openedBy: { threadId: levelA1.threadId } });
    expect(await titled("Ledger A.1.1.1")).toBeUndefined();
    await expect.poll(() => evidence().filter((turn) => turn.planKey === "BACK").map((turn) => turn.threadId), { timeout: 60_000 })
      .toEqual(expect.arrayContaining([levelA1.threadId, levelA.threadId]));
    expect(evidence().some((turn) => turn.unplanned)).toBe(false);
  } finally {
    await session.close();
  }
}, 180_000);

it("hands a thread's result to its parent once, after the carry-on that checked its change", async () => {
  const session = await launchVerificationServer(process.env, undefined, undefined, undefined, { scripted: true });
  const cli = (...args: string[]) => runControlDusk(args, { env: { DUSK_URL: session.info.url } }) as Promise<any>;
  const api = (path: string) => request(path, {}, session.info.url) as Promise<any>;
  try {
    const bot = (await cli("new-bot", "--name", "Fixer")).bot;
    const planPath = join(session.info.dataDir, "room-plan.json");
    const change = { tool: "update_switch", arguments: {}, anyOutcome: true };
    writeFileSync(planPath, JSON.stringify({ [bot.id]: { script: [
      { key: "JOB", match: ["FIX-JOB"], steps: [{ tool: "start_thread", arguments: { title: "Switch fix", message: "FIX-SELF: fix the switch" } }], reply: "Opened a thread for the switch." },
      { key: "SELF", match: ["FIX-SELF"], streamTools: true, steps: [change], reply: "Done, the switch is updated." },
      { key: "CHECK", match: ["check it once"], streamTools: true, steps: [change], reply: "Checked it again: the switch is updated." },
      { key: "BACK", match: ["finished [thread id:"], repeat: true, reply: "Read the thread's result." },
    ] } }));
    const evidence = (): any[] => existsSync(`${planPath}.evidence.jsonl`)
      ? readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : [];
    const results = async () => ((await api(`/api/threads/${bot.activeTaskId}/messages?limit=200`)).messages as any[])
      .filter((line) => String(line.text).includes("#Switch fix finished")).map((line) => String(line.text));

    await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", "FIX-JOB: fix the switch in a thread");
    await expect.poll(async () => (await results()).some((text) => text.includes("Checked it again")), { timeout: 60_000 }).toBe(true);
    await expect.poll(() => evidence().some((turn) => turn.planKey === "BACK"), { timeout: 30_000 }).toBe(true);
    await cli("wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "30");
    expect(await results()).toEqual([expect.stringMatching(/ finished \[thread id: [^\]]+\]:\n\nDone, the switch is updated\.\n\nChecked it again: the switch is updated\.$/)]);
    expect(evidence().filter((turn) => turn.planKey === "BACK")).toHaveLength(1);
    expect(evidence().some((turn) => turn.unplanned)).toBe(false);
  } finally {
    await session.close();
  }
}, 120_000);
