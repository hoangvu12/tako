import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";

import { runControlTako } from "../../scripts/control-tako.ts";
import { launchRestartableServer } from "./testing/restartable-server.ts";

type Bot = { id: string; name: string; threadId: string; tasks: Array<{ threadId: string; title: string }> };

const send = async (url: string, method: string, path: string, body?: unknown) => {
  const response = await fetch(`${url}${path}`, { method, headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: response.status, body: await response.json() as any };
};

it("starts a fresh folder and one saved by the version before on Auto, and the update keeps the person's bots, chats, routines, memory, apps and logins", async () => {
  const server = await launchRestartableServer({ env: { TAKO_DEFAULT_PERMISSION_MODE: "" } });
  const { url } = server;
  const made = async (method: string, path: string, body: unknown) => {
    const answer = await send(url, method, path, body);
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body;
  };
  const mode = async () => (await send(url, "GET", "/api/config")).body.permissions.mode;
  try {
    expect(await mode()).toBe("auto");

    const { bot: keeper } = await made("POST", "/api/bots", { name: "Keeper" }) as { bot: Bot };
    const { bot: reader } = await made("POST", "/api/bots", { name: "Reader" }) as { bot: Bot };
    await made("PATCH", `/api/bots/${reader.id}`, { approvals: "read-only" });
    await made("POST", `/api/bots/${keeper.id}/tasks`, { title: "Tax papers", select: false });
    await runControlTako(["send", "--bot", keeper.id, "--text", "remember the dentist on Friday", "--url", url]);
    await runControlTako(["wait", "--bot", keeper.id, "--timeout", "60", "--url", url]);
    await made("POST", "/api/routines", { name: "Morning news", prompt: "Read me the news.", botId: keeper.id, enabled: false, schedule: { type: "once", at: Date.now() + 86_400_000 } });
    await made("POST", `/api/bots/${keeper.id}/library/facts`, { type: "world", fact: "Sam drinks green tea.", meta: { kind: "person", name: "Sam" } });
    await made("POST", "/api/mcp/servers", { name: "orders", command: process.execPath, args: ["--version"] });
    await made("POST", "/api/logins", { site: "stilt.example", username: "someone", password: "fake-password", bots: [keeper.id] });

    const everything = async () => {
      const bots = ((await send(url, "GET", "/api/bots?messages=0")).body.bots as Array<Bot & { approvals?: string }>).filter((bot) => [keeper.id, reader.id].includes(bot.id));
      return {
        bots: bots.map(({ id, name, approvals, tasks }) => ({ id, name, approvals, chats: tasks.map((task) => [task.threadId, task.title]).sort() })),
        chat: ((await send(url, "GET", `/api/threads/${keeper.threadId}/messages?limit=200`)).body.messages as Array<{ role: string; kind: string; text?: string }>).filter((line) => line.kind === "text").map(({ role, text }) => [role, text]),
        routines: ((await send(url, "GET", "/api/routines")).body.routines as Array<{ id: string; name: string; prompt: string; botId: string; enabled: boolean }>).map(({ id, name, prompt, botId, enabled }) => ({ id, name, prompt, botId, enabled })),
        memory: ((await send(url, "GET", `/api/bots/${keeper.id}/library`)).body.facts as Array<{ text: string }>).map(({ text }) => text),
        apps: ((await send(url, "GET", "/api/mcp/servers")).body.servers as Array<{ name: string }>).map(({ name }) => name).sort(),
        logins: ((await send(url, "GET", "/api/logins")).body.logins as Array<{ site: string; username: string; bots?: string[] }>).map(({ site, username, bots }) => ({ site, username, bots })),
      };
    };
    const before = await everything();
    expect(before.bots.map((bot) => [bot.name, bot.approvals])).toEqual(expect.arrayContaining([["Keeper", undefined], ["Reader", "read-only"]]));
    expect(before.chat.map(([, text]) => text)).toContain("remember the dentist on Friday");
    expect([before.routines.length, before.memory, before.apps, before.logins.length]).toEqual([1, ["Sam drinks green tea."], ["orders"], 1]);

    await server.stop();
    const botsFile = join(server.dataDir, "bots.json"), configFile = join(server.dataDir, "config.json");
    const savedBots = JSON.parse(readFileSync(botsFile, "utf8")) as Array<Record<string, unknown> & { id: string; threadId: string; tasks: Array<Record<string, unknown>> }>;
    writeFileSync(botsFile, JSON.stringify(savedBots.map((bot) => ({
      ...bot,
      ...(bot.id === keeper.id
        ? { approvalMode: "custom", autoApprove: false, approvalGrant: { requestId: "r1", mode: "custom", phase: "prepared", threadId: bot.threadId, threadOnly: true } }
        : { approvalMode: "full", autoApprove: false }),
      alwaysAllow: ["Bash(git status)"], approvePeerComms: true, emailReview: false, outbound: { policy: "allow", dailyCap: 20 },
      tasks: bot.tasks.map((task, index) => ({ ...task, approvalMode: index ? "edits" : "ask", autoApprove: Boolean(index), alwaysAllow: ["Bash(ls)"] })),
    }))));
    writeFileSync(configFile, JSON.stringify({ ...JSON.parse(readFileSync(configFile, "utf8")), safetyFloor: { enabled: true } }));
    await server.start();

    expect(await mode()).toBe("auto");
    expect(await everything()).toEqual(before);
    for (const bot of (await send(url, "GET", "/api/bots?messages=0")).body.bots as Array<Bot>) {
      for (const gone of ["approvalMode", "alwaysAllow", "approvePeerComms", "emailReview", "outbound"]) expect(bot).not.toHaveProperty(gone);
      for (const task of bot.tasks) for (const gone of ["approvalMode", "alwaysAllow"]) expect(task).not.toHaveProperty(gone);
    }
    expect((await send(url, "GET", "/api/config")).body).not.toHaveProperty("safetyFloor");
  } finally {
    await server.close();
  }
}, 180_000);
