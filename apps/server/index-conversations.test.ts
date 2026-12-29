import { readJsonFileWhenReady } from "./testing/http-fixture.ts";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vite-plus/test";
import { openSse } from "./testing/sse.ts";
import { BASE, home, fakeClaudeDump, fakeClaudeApiError, oneShotTextFile, oneShotTextDump, api, releaseTurn, delayedJsonBody, startIndexServer, nothingStaysHeldAfterEachTest } from "./testing/index-server.ts";

startIndexServer();

describe("harness HTTP API", () => {
  nothingStaysHeldAfterEachTest();

  it("returns the canonical stored user message for a send", async () => {
    const created = await api("POST", "/api/bots", {
      modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      requireAvailableModel: true,
    });
    expect(created.status).toBe(201);
    const bot = created.body.bot;
    try {
      const direct = await api("POST", `/api/bots/${bot.id}/messages`, { text: "canonical direct" });
      expect(direct.status).toBe(202);
      expect(direct.body).toMatchObject({
        ok: true,
        threadId: bot.threadId,
        message: {
          id: expect.any(String),
          at: expect.any(Number),
          role: "user",
          kind: "text",
          text: "canonical direct",
        },
      });
      const afterDirect = (await api("GET", "/api/bots?messages=20")).body.bots.find(
        (candidate: { id: string }) => candidate.id === bot.id,
      );
      expect(direct.body.message).not.toHaveProperty("requestPending");
      expect(afterDirect.messages.find((message: { id: string }) => message.id === direct.body.message.id))
        .toEqual({ ...direct.body.message, requestPending: true });

      expect((await api("POST", `/api/bots/${bot.id}/interrupt`)).status).toBe(200);
      await expect.poll(async () => {
        const state = (await api("GET", "/api/bots?messages=0")).body;
        return state.bots.find((candidate: { id: string }) => candidate.id === bot.id)?.busy;
      }, { timeout: 5_000 }).toBe(false);
    } finally {
      await api("POST", `/api/bots/${bot.id}/interrupt`).catch(() => undefined);
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("deduplicates direct send retries by sendId, including after the accepted task becomes inactive", async () => {
    const created = await api("POST", "/api/bots", {
      modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      requireAvailableModel: true,
    });
    expect(created.status).toBe(201);
    const bot = created.body.bot;
    const originalThreadId = bot.threadId;
    const sendId = "direct_retry_1234567890";
    const request = { text: "retry this direct message once", threadId: originalThreadId, sendId };
    try {
      const first = await api("POST", `/api/bots/${bot.id}/messages`, request);
      expect(first.status).toBe(202);
      expect(first.body).toMatchObject({
        ok: true,
        threadId: originalThreadId,
        message: { role: "user", kind: "text", text: request.text, sendId },
      });

      const duplicate = await api("POST", `/api/bots/${bot.id}/messages`, request);
      expect(duplicate.status).toBe(202);
      expect(first.body.message).not.toHaveProperty("requestPending");
      const pendingReceipt = { ...first.body, message: { ...first.body.message, requestPending: true } };
      expect(duplicate.body).toEqual(pendingReceipt);

      const conflict = await api("POST", `/api/bots/${bot.id}/messages`, {
        ...request,
        text: "a different message cannot reuse that identity",
      });
      expect(conflict.status).toBe(409);
      expect(conflict.body.error).toMatch(/sendId already belongs/i);

      const invalid = await api("POST", `/api/bots/${bot.id}/messages`, {
        text: "invalid identity must not land",
        threadId: originalThreadId,
        sendId: "short",
      });
      expect(invalid.status).toBe(400);

      const accepted = (await api("GET", "/api/bots?messages=50")).body.bots.find(
        (candidate: { id: string }) => candidate.id === bot.id,
      );
      expect(accepted.messages.filter((message: { role: string; sendId?: string }) =>
        message.role === "user" && message.sendId === sendId
      )).toHaveLength(1);
      expect(accepted.messages.some((message: { text?: string }) => message.text === "invalid identity must not land"))
        .toBe(false);

      await api("POST", `/api/bots/${bot.id}/interrupt`, { threadId: originalThreadId });
      await expect.poll(async () => {
        const state = (await api("GET", "/api/bots?messages=0")).body.bots.find(
          (candidate: { id: string }) => candidate.id === bot.id,
        );
        return state?.busy;
      }, { timeout: 5_000 }).toBe(false);

      const nextTask = await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Now active" });
      expect(nextTask.status).toBe(201);
      expect(nextTask.body.task.threadId).not.toBe(originalThreadId);

      const inactiveRetry = await api("POST", `/api/bots/${bot.id}/messages`, request);
      expect(inactiveRetry.status).toBe(202);
      expect(inactiveRetry.body).toEqual({
        ...pendingReceipt, message: { ...pendingReceipt.message, requestCancelled: true },
      });
      const current = (await api("GET", "/api/bots?messages=0")).body.bots.find(
        (candidate: { id: string }) => candidate.id === bot.id,
      );
      expect(current.threadId).toBe(nextTask.body.task.threadId);
    } finally {
      await api("POST", `/api/bots/${bot.id}/interrupt`, {}).catch(() => undefined);
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("replaces a first-message snippet title with a generated one once the one-shot answers", async () => {
    writeFileSync(oneShotTextFile, "Fix login timeout\n");
    const created = await api("POST", "/api/bots", {
      modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      requireAvailableModel: true,
    });
    expect(created.status).toBe(201);
    const bot = created.body.bot;
    try {
      const sent = await api("POST", `/api/bots/${bot.id}/messages`, {
        text: "every login hangs after the session expires",
      });
      expect(sent.status).toBe(202);
      await expect.poll(async () => {
        const state = (await api("GET", "/api/bots?messages=0")).body.bots.find(
          (candidate: { id: string }) => candidate.id === bot.id,
        );
        return state?.tasks?.find((task: { threadId: string }) => task.threadId === sent.body.threadId)?.title;
      }, { timeout: 5_000 }).toBe("Fix login timeout");
    } finally {
      await api("POST", `/api/bots/${bot.id}/interrupt`).catch(() => undefined);
      await api("DELETE", `/api/bots/${bot.id}`);
      rmSync(oneShotTextFile, { force: true });
    }
  });

  it("keeps the snippet title when the one-shot fails", async () => {
    rmSync(oneShotTextFile, { force: true });
    const created = await api("POST", "/api/bots", {
      modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      requireAvailableModel: true,
    });
    expect(created.status).toBe(201);
    const bot = created.body.bot;
    try {
      const firstMessage = "summarize the deploy notes";
      rmSync(oneShotTextDump, { force: true });
      const sent = await api("POST", `/api/bots/${bot.id}/messages`, { text: firstMessage });
      expect(sent.status).toBe(202);
      await expect.poll(() => existsSync(oneShotTextDump), { timeout: 5_000 }).toBe(true);
      const seen = JSON.parse(readFileSync(oneShotTextDump, "utf8"));
      const outputAt = seen.argv.indexOf("--output-format");
      expect(outputAt).toBeGreaterThan(-1);
      // json: the title call is booked to the usage ledger, which reads its usage
      expect(seen.argv[outputAt + 1]).toBe("json");
      expect(seen.prompt).toContain("Name the conversation");
      await new Promise((resolve) => setTimeout(resolve, 150));
      const state = (await api("GET", "/api/bots?messages=0")).body.bots.find(
        (candidate: { id: string }) => candidate.id === bot.id,
      );
      expect(state.tasks.find((task: { threadId: string }) => task.threadId === sent.body.threadId).title)
        .toBe(firstMessage);
    } finally {
      await api("POST", `/api/bots/${bot.id}/interrupt`).catch(() => undefined);
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("sends an earlier image as native pixels again when an edit rewinds the chat", async () => {
    const created = await api("POST", "/api/bots", {
      modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      requireAvailableModel: true,
    });
    expect(created.status).toBe(201);
    const bot = created.body.bot;
    try {
      const png = Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
        "base64",
      );
      const uploaded = await fetch(`${BASE}/api/attachments`, {
        method: "POST",
        headers: { "content-type": "image/png" },
        body: new Uint8Array(png),
      });
      expect(uploaded.status).toBe(201);
      const { path: imagePath } = await uploaded.json() as { path: string };
      type Dump = { prompt: { message: { content: string | Array<{ type: string; source?: { data?: string } }> } } };
      const imageBlocks = (dump: Dump) => {
        const { content } = dump.prompt.message;
        return typeof content === "string" ? [] : content.filter((part) => part.type === "image");
      };

      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${bot.id}/messages`, {
        text: `Describe this screenshot\n\n<attached-image path="${imagePath}" name="tiny.png" />`,
      })).status).toBe(202);
      expect(imageBlocks(await readJsonFileWhenReady<Dump>(fakeClaudeDump, 20_000))).toHaveLength(1);
      await releaseTurn(bot.id);

      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "what colour is it" })).status).toBe(202);
      await readJsonFileWhenReady(fakeClaudeDump);
      await releaseTurn(bot.id);
      const followUp = (await api("GET", `/api/threads/${bot.threadId}/messages`)).body.messages
        .find((message: { role: string; text?: string }) => message.role === "user" && message.text === "what colour is it");

      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${bot.id}/messages/${followUp.id}/edit`, { text: "what shape is it" })).status)
        .toBe(202);
      const rewound = await readJsonFileWhenReady<Dump>(fakeClaudeDump);
      expect(JSON.stringify(rewound.prompt)).toContain("Describe this screenshot");
      expect(imageBlocks(rewound)).toEqual([
        expect.objectContaining({ source: expect.objectContaining({ data: png.toString("base64") }) }),
      ]);
      expect(JSON.stringify(rewound.prompt)).not.toContain("attached-image");
      expect(JSON.stringify(rewound.prompt)).not.toContain(imagePath);
      await releaseTurn(bot.id);
    } finally {
      await api("POST", `/api/bots/${bot.id}/interrupt`, {}).catch(() => undefined);
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("keeps a chat going past a stored picture that is no image, and past an engine refusing a picture", async () => {
    const created = await api("POST", "/api/bots", {
      modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
      requireAvailableModel: true,
    });
    expect(created.status).toBe(201);
    const bot = created.body.bot;
    const note = "[An attached image could not be read, so it was left out.]";
    type Dump = { prompt: { message: { content: string | Array<{ type: string; text?: string }> } } };
    const imageBlocks = (dump: Dump) => {
      const { content } = dump.prompt.message;
      return typeof content === "string" ? [] : content.filter((part) => part.type === "image");
    };
    const upload = async () => {
      const png = Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
        "base64",
      );
      const uploaded = await fetch(`${BASE}/api/attachments`, { method: "POST", headers: { "content-type": "image/png" }, body: new Uint8Array(png) });
      expect(uploaded.status).toBe(201);
      return (await uploaded.json() as { path: string }).path;
    };
    const send = async (text: string) => {
      rmSync(fakeClaudeDump, { force: true });
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text })).status).toBe(202);
      return readJsonFileWhenReady<Dump>(fakeClaudeDump, 20_000);
    };
    try {
      // a picture stored before uploads were checked: its bytes turned into text on the way
      const broken = await upload();
      writeFileSync(broken, Buffer.concat([Buffer.from("efbfbd504e470d0a1a0a", "hex"), Buffer.from("0000")]));
      const first = await send(`What is this\n\n<attached-image path="${broken}" name="bad.png" />`);
      expect(imageBlocks(first)).toEqual([]);
      expect(JSON.stringify(first.prompt)).toContain(note);
      await releaseTurn(bot.id);

      // a picture whose bytes look right that the engine still cannot decode
      const refused = await upload();
      expect(imageBlocks(await send(`Describe this screenshot\n\n<attached-image path="${refused}" name="tiny.png" />`))).toHaveLength(1);
      await releaseTurn(bot.id);
      writeFileSync(fakeClaudeApiError, "API Error: 400 messages.0.content.0.image.source.base64.data: Could not process image");
      try {
        await send("what colour is it");
        await expect.poll(async () => (await api("GET", "/api/bots?messages=0")).body.bots
          .find((candidate: { id: string }) => candidate.id === bot.id)?.busy, { timeout: 10_000, interval: 20 }).toBe(false);
      } finally { rmSync(fakeClaudeApiError, { force: true }); }

      // the next turn starts a new engine session that replays the chat with the earlier pictures left out
      const after = await send("and what shape is it");
      expect(imageBlocks(after)).toEqual([]);
      expect(JSON.stringify(after.prompt)).toContain("Describe this screenshot");
      expect(JSON.stringify(after.prompt)).toContain(note);
      expect(JSON.stringify(after.prompt)).not.toContain(refused);
      await releaseTurn(bot.id);
    } finally {
      rmSync(fakeClaudeApiError, { force: true });
      await api("POST", `/api/bots/${bot.id}/interrupt`, {}).catch(() => undefined);
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("switches a bot's selected task without stopping its running task", async () => {
    const bot = (await api("POST", "/api/bots")).body.bot;
    let runningTask = bot.threadId;
    try {
      const instances = (await api("GET", "/api/instances")).body.instances;
      const claude = instances.find((instance: { instanceId: string }) => instance.instanceId === "claude");
      expect(claude.snapshot.state).toBe("available");
      expect((await api("PATCH", `/api/bots/${bot.id}`, {
        modelSelection: { instanceId: "claude", model: claude.models.default },
      })).status).toBe(200);

      const originalTask = bot.threadId;
      const created = await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Running task" });
      expect(created.status).toBe(201);
      runningTask = created.body.task.threadId;
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "keep running" })).status).toBe(202);

      await expect.poll(async () => {
        const state = (await api("GET", "/api/bots?messages=0")).body.bots.find(
          (candidate: { id: string }) => candidate.id === bot.id,
        );
        return state?.busy;
      }).toBe(true);

      const switched = await api("POST", `/api/bots/${bot.id}/tasks/${originalTask}`);
      expect(switched.status).toBe(200);
      const current = (await api("GET", "/api/bots?messages=0")).body.bots.find(
        (candidate: { id: string }) => candidate.id === bot.id,
      );
      expect(current.threadId).toBe(originalTask);
      expect(current.tasks.find((task: { threadId: string }) => task.threadId === runningTask)?.busy).toBe(true);
      expect(current.tasks.find((task: { threadId: string }) => task.threadId === originalTask)?.busy).toBe(false);
      expect((await api("POST", `/api/bots/${bot.id}/interrupt`, { threadId: runningTask })).status).toBe(200);
      await expect.poll(async () => (await api("GET", "/api/bots?messages=0")).body.bots.find(
        (candidate: { id: string }) => candidate.id === bot.id,
      )?.tasks.find((task: { threadId: string }) => task.threadId === runningTask)?.busy).toBe(false);
    } finally {
      await api("POST", `/api/bots/${bot.id}/interrupt`, { threadId: runningTask });
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it.each(["tasks", "active-branch"])("rechecks bot state after a delayed body for %s", async (operation) => {
    const bot = (await api("POST", "/api/bots")).body.bot;
    const claude = (await api("GET", "/api/instances")).body.instances.find(
      (instance: { instanceId: string }) => instance.instanceId === "claude",
    );
    expect((await api("PATCH", `/api/bots/${bot.id}`, {
      modelSelection: { instanceId: "claude", model: claude.models.default },
    })).status).toBe(200);
    const before = (await api("GET", "/api/bots")).body.bots.find(
      (candidate: { id: string }) => candidate.id === bot.id,
    );
    const held = await delayedJsonBody("POST", `/api/bots/${bot.id}/${operation}`,
      operation === "tasks" ? { title: "Delayed task" } : { messageId: before.messages[0].id });
    try {
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "keep running" })).status).toBe(202);
      await expect.poll(async () => (await api("GET", "/api/bots?messages=0")).body.bots.find(
        (candidate: { id: string }) => candidate.id === bot.id,
      )?.busy).toBe(true);
      const completed = await held.finish();
      const current = (await api("GET", "/api/bots")).body.bots.find(
        (candidate: { id: string }) => candidate.id === bot.id,
      );
      if (operation === "tasks") {
        expect(completed.status).toBe(201);
        expect(current.threadId).toBe(completed.body.task.threadId);
        expect(current.tasks).toHaveLength(before.tasks.length + 1);
        expect(completed.body.bot.modelSelection).toEqual(before.modelSelection);
        expect(completed.body.task.modelSelection).toEqual(before.modelSelection);
        expect(completed.body.task.busy).toBe(false);
      } else {
        expect(completed.status).toBe(409);
        expect(completed.body.error).toMatch(/working/i);
        expect(current.threadId).toBe(before.threadId);
        expect(current.tasks).toHaveLength(before.tasks.length);
      }
      expect(current.tasks.find((task: { threadId: string }) => task.threadId === before.threadId)?.busy).toBe(true);
      const running = (await api("GET", `/api/threads/${before.threadId}/messages`)).body;
      expect(running.activeLeafId).not.toBe(before.messages[0].id);
      expect(running.messages.some((message: { text?: string }) => message.text === "keep running")).toBe(true);
    } finally {
      held.close();
      await api("POST", `/api/bots/${bot.id}/interrupt`, { threadId: before.threadId });
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("refuses to interrupt a conversation after its active task changed", async () => {
    const bot = (await api("POST", "/api/bots")).body.bot;
    try {
      const wrongBot = await api("POST", `/api/bots/${bot.id}/interrupt`, { threadId: "old-task" });
      expect(wrongBot.status).toBe(409);
      expect((await api("POST", `/api/bots/${bot.id}/interrupt`, { threadId: bot.threadId })).status).toBe(200);
      const route = `/api/bots/${bot.id}/interrupt`;
      const compatibleNull = await fetch(`${BASE}${route}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "null",
      });
      expect(compatibleNull.status).toBe(200);
      const rejectedArray = await fetch(`${BASE}${route}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "[]",
      });
      expect(rejectedArray.status).toBe(400);
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("pins sends to the expected task and offers compact switch responses", async () => {
    const bot = (await api("POST", "/api/bots")).body.bot;
    try {
      const wrongBot = await api("POST", `/api/bots/${bot.id}/messages`, {
        text: "Do not reroute me",
        threadId: "old-task",
      });
      expect(wrongBot.status).toBe(409);
      expect(wrongBot.body.error).toMatch(/switched tasks/i);

      const botOriginal = bot.threadId;
      const botTask = await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Second" });
      expect(botTask.status).toBe(201);
      const compactBot = await api("POST", `/api/bots/${bot.id}/tasks/${botOriginal}?messages=0`, {});
      expect(compactBot.status).toBe(200);
      expect(compactBot.body.bot.threadId).toBe(botOriginal);
      expect(compactBot.body.bot.tasks).toHaveLength(2);
      expect(compactBot.body.bot).not.toHaveProperty("messages");
      expect(compactBot.body.bot).not.toHaveProperty("activeLeafId");
    } finally {
      await api("POST", `/api/bots/${bot.id}/interrupt`, {});
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });

  it("records where the person stopped reading a thread", async () => {
    const bot = (await api("POST", "/api/bots", {})).body.bot;
    try {
      const task = async () => (await api("GET", "/api/bots")).body.bots
        .find((candidate: { id: string }) => candidate.id === bot.id)
        .tasks.find((candidate: { threadId: string }) => candidate.threadId === bot.threadId);
      const newest = (await api("GET", `/api/threads/${bot.threadId}/messages?limit=50`)).body.messages.at(-1)?.id;
      expect(newest).toBeTruthy();
      expect((await task()).lastReadMessageId).toBeUndefined();
      expect((await api("PATCH", `/api/bots/${bot.id}`, { unread: true })).status).toBe(200);
      const read = await api("POST", `/api/bots/${bot.id}/read`, { threadId: bot.threadId });
      expect(read.status).toBe(200);
      expect(await task()).toMatchObject({ unread: false, lastReadMessageId: newest });
    } finally {
      await api("DELETE", `/api/bots/${bot.id}`);
    }
  });
});

describe("message pages", () => {
  const seedChat = async (count: number) => {
    const messages = Array.from({ length: count }, (_, i) => ({ id: `p${i}`, role: "user", text: `page probe ${i}`, at: 1_700_000_000_000 + i, parentId: i ? `p${i - 1}` : null }));
    const imported = await api("POST", "/api/teams/import", {
      format: "tako.backup", version: 1, name: "Paging", exportedAt: 1, routines: [],
      bots: [{ key: "pager", name: "Pager", title: "", description: "", color: "green", chiefOfStaff: false, hidden: false, playbooks: [], activeTask: "main", tasks: [{ key: "main", title: "Paging", createdAt: 1_700_000_000_000, activeLeafId: `p${count - 1}`, messages }] }],
    });
    expect(imported.status, JSON.stringify(imported.body)).toBe(201);
    const after = await api("GET", "/api/bots");
    return after.body.bots.find((bot: { id: string }) => bot.id === imported.body.bots[0].id);
  };

  it("returns the whole transcript when nothing is asked for", async () => {
    const chat = await seedChat(6);
    expect(chat.messages).toHaveLength(6);
    expect(chat).not.toHaveProperty("hasMore");
  });

  it("returns only the newest n when asked", async () => {
    const full = await seedChat(6);
    const { status, body } = await api("GET", "/api/bots?messages=2");
    expect(status).toBe(200);
    const slim = body.bots.find((bot: { id: string }) => bot.id === full.id);
    expect(slim.messages).toHaveLength(2);
    expect(slim.hasMore).toBe(true);
    expect(slim.messages.map((msg: { id: string }) => msg.id)).toEqual(
      full.messages.slice(-2).map((msg: { id: string }) => msg.id),
    );
    expect(body.bots.every((b: { messages: unknown[] }) => b.messages.length <= 2)).toBe(true);
  });

  it("pages backwards from a message the client already holds", async () => {
    const full = await seedChat(6);
    const fourth = full.messages[3];

    const { status, body } = await api("GET", `/api/threads/${full.threadId}/messages?before=${fourth.id}&limit=2`);
    expect(status).toBe(200);
    expect(body.messages.map((msg: { id: string }) => msg.id)).toEqual(
      full.messages.slice(1, 3).map((msg: { id: string }) => msg.id),
    );
    expect(body.hasMore).toBe(true);

    const top = await api("GET", `/api/threads/${full.threadId}/messages?limit=200`);
    expect(top.body.hasMore).toBe(false);
    expect(top.body.messages).toHaveLength(6);
  });

  it("returns a bounded transcript window around a search result", async () => {
    const full = await seedChat(9);
    const target = full.messages[4];
    const result = await api("GET", `/api/threads/${full.threadId}/messages?around=${target.id}&limit=5`);
    expect(result.status).toBe(200);
    expect(result.body.messages.map((message: { id: string }) => message.id)).toEqual(
      full.messages.slice(2, 7).map((message: { id: string }) => message.id),
    );
    expect(result.body.hasMore).toBe(true);
    expect((await api("GET", `/api/threads/${full.threadId}/messages?around=nope`)).status).toBe(404);
    expect((await api("GET", `/api/threads/${full.threadId}/messages?around=${target.id}&before=${target.id}`)).status).toBe(400);
  });

  it("refuses a cursor or size it cannot page from", async () => {
    const full = await seedChat(1);
    expect((await api("GET", `/api/threads/${full.threadId}/messages?before=nope`)).status).toBe(404);
    expect((await api("GET", "/api/threads/not-a-thread/messages")).status).toBe(404);
    expect((await api("GET", "/api/bots?messages=-1")).status).toBe(400);
    expect((await api("GET", "/api/bots?messages=lots")).status).toBe(400);
    expect((await api("GET", `/api/threads/${full.threadId}/messages?limit=1.5`)).status).toBe(400);
  });

  it("bounds a bot thread switch the same way as a snapshot", async () => {
    const { body } = await api("GET", "/api/bots?messages=0");
    const bot = body.bots[0];
    const created = await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Second" });
    expect(created.status).toBe(201);

    const paged = await api("POST", `/api/bots/${bot.id}/tasks/${bot.threadId}?messages=1`);
    expect(paged.status).toBe(200);
    expect(paged.body.bot.threadId).toBe(bot.threadId);
    expect(paged.body.bot.messages.length).toBeLessThanOrEqual(1);
    expect(paged.body.bot).toHaveProperty("hasMore");

    await api("POST", `/api/bots/${bot.id}/tasks/${created.body.task.threadId}`);
    const settings = await api("POST", `/api/bots/${bot.id}/tasks/${bot.threadId}?messages=0`);
    expect(settings.body.bot).not.toHaveProperty("messages");

    await api("DELETE", `/api/bots/${bot.id}/tasks/${created.body.task.threadId}`);
  });

  it("keeps the switch frame bounded, so a paged switch never emits the whole thread", async () => {
    // Longer than one default page: a frame carrying all of it is the payload the bounded page exists to avoid.
    const full = await seedChat(60);
    const created = await api("POST", `/api/bots/${full.id}/tasks`, { title: "Second" });
    await api("POST", `/api/bots/${full.id}/tasks/${created.body.task.threadId}`);

    const stream = await openSse(`${BASE}/api/events`);
    try {
      const paged = await api("POST", `/api/bots/${full.id}/tasks/${full.threadId}?messages=5`);
      expect(paged.status).toBe(200);
      expect(paged.body.bot.messages).toHaveLength(5);

      // The switch also emits a settings-only frame; this one carries a transcript and must stay bounded.
      const frame = await stream.until((f) => f.kind === "bot"
        && f.bot?.id === full.id
        && f.bot?.threadId === full.threadId
        && Array.isArray(f.bot?.messages));
      expect(frame.bot.messages.length).toBeLessThanOrEqual(50);
      expect(frame.bot.messages.length).toBeLessThan(full.messages.length);
      expect(frame.bot.hasMore).toBe(true);
      expect(frame.bot.messages.at(-1).id).toBe(full.messages.at(-1).id);
      expect(stream.frames.every((f: any) => (f.bot?.messages?.length ?? 0) < full.messages.length)).toBe(true);
    } finally {
      stream.close();
      await api("DELETE", `/api/bots/${full.id}`);
    }
  });

  it("404s an image on a message that has none", async () => {
    const full = await seedChat(1);
    const res = await fetch(`${BASE}/api/threads/${full.threadId}/messages/${full.messages[0].id}/image`);
    expect(res.status).toBe(404);
  });

  it("downloads only a file linked by the exact stored bot message", async () => {
    const threadId = "test-linked-file-thread";
    const linkedFile = join(home, ".tako", "workspaces", "test-chat-bot", "phone report.md");
    const response = await fetch(
      `${BASE}/api/threads/${threadId}/messages/linked-file-message/file`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        // Native URL handling decodes the `%20` carried by the stored href.
        body: JSON.stringify({ path: linkedFile }),
      },
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("# Phone-ready report\n");
    expect(response.headers.get("content-type")).toContain("text/markdown");
    expect(response.headers.get("content-disposition")).toContain("phone%20report.md");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");

    expect((await api(
      "POST",
      `/api/threads/${threadId}/messages/prose-file-message/file`,
      { path: linkedFile },
    )).status).toBe(403);
    expect((await api(
      "POST",
      `/api/threads/${threadId}/messages/linked-file-message/file`,
      { path: join(home, ".tako", "workspaces", "test-chat-bot", "other.md") },
    )).status).toBe(403);
    expect((await fetch(`${BASE}/api/threads/${threadId}/messages/no-such-message/file`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path: linkedFile }),
    })).status).toBe(404);
  });

  it("downloads a structured generated image from an image-only reply", async () => {
    const image = join(home, ".tako", "attachments", "generated.png");
    const response = await fetch(`${BASE}/api/threads/test-linked-file-thread/messages/generated-image-message/file`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: image }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(await response.text()).toBe("generated image bytes");
  });

  it("confines structured generated images to their message and private image files", async () => {
    const image = join(home, ".tako", "attachments", "generated.png");
    const route = (id: string) => `/api/threads/test-linked-file-thread/messages/${id}/file`;
    expect((await api("POST", route("prose-file-message"), { path: image })).status).toBe(403);
    expect((await api("POST", route("generated-image-message"), { path: join(home, ".tako", "attachments", "other.png") })).status).toBe(403);
    expect((await api("POST", route("outside-generated-image-message"), { path: join(home, ".tako", "workspaces", "test-chat-bot", "preview.png") })).status).toBe(403);
    expect((await api("POST", route("not-image-attachment-message"), { path: join(home, ".tako", "attachments", "shared-notes.pdf") })).status).toBe(415);
  });

  it("downloads an image rendered by the exact stored bot message", async () => {
    const threadId = "test-linked-file-thread";
    const linkedImage = join(home, ".tako", "workspaces", "test-chat-bot", "preview.png");
    const response = await fetch(`${BASE}/api/threads/${threadId}/messages/linked-image-message/file`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path: linkedImage }),
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("png preview bytes");
    expect(response.headers.get("content-type")).toBe("image/png");
  });

  it("streams an authorized message image directly into the preview", async () => {
    const threadId = "test-linked-file-thread";
    const response = await fetch(
      `${BASE}/api/threads/${threadId}/messages/linked-image-message/file?preview=1&ref=0`,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("content-disposition")).toBe("inline");
    expect(response.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.text()).toBe("png preview bytes");

    expect((await fetch(
      `${BASE}/api/threads/${threadId}/messages/linked-file-message/file?preview=1&ref=0`,
    )).status).toBe(400);
    expect((await fetch(
      `${BASE}/api/threads/${threadId}/messages/prose-file-message/file?preview=1&ref=0`,
    )).status).toBe(400);

    const window = await api("POST", "/api/auth/pairing", { scopes: ["client"] });
    const paired = await fetch(`${BASE}/api/auth/pair`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: window.body.code }),
    });
    const asChatOnly = { authorization: `Bearer ${((await paired.json()) as any).token as string}` };
    const preview = await fetch(`${BASE}/api/threads/${threadId}/messages/linked-image-message/file?preview=1&ref=0`, { headers: asChatOnly });
    expect(preview.status).toBe(200);
    expect(await preview.text()).toBe("png preview bytes");
    expect((await fetch(`${BASE}/api/threads/${threadId}/messages/linked-file-message/file?preview=1&ref=0`, { headers: asChatOnly })).status).toBe(400);
    expect((await fetch(`${BASE}/api/threads/${threadId}/messages/linked-image-message/file?preview=1`, { headers: asChatOnly })).status).toBe(400);
    expect((await fetch(`${BASE}/api/threads/${threadId}/messages/no-such-message/file?preview=1&ref=0`, { headers: asChatOnly })).status).toBe(404);
    expect((await fetch(`${BASE}/api/threads/${threadId}/messages/linked-image-message/file`, { headers: asChatOnly })).status).toBe(404);
  });

  it("shows the copy a bot delivered of an outside picture, and says why one it never delivered is refused", async () => {
    const threadId = "test-linked-file-thread";
    const ref = "Heidi, 51 – Sideboard\n\n".length;
    const refused = await fetch(`${BASE}/api/threads/${threadId}/messages/outside-image-message/file?preview=1&ref=${ref}`);
    expect(refused.status).toBe(403);
    expect(((await refused.json()) as { code?: string }).code).toBe("outside_workspace");

    const delivered = await fetch(`${BASE}/api/threads/${threadId}/messages/delivered-image-reply-message/file?preview=1&ref=${ref}`);
    expect(delivered.status).toBe(200);
    expect(delivered.headers.get("content-type")).toBe("image/png");
    expect(await delivered.text()).toBe("delivered photo bytes");

    const saved = await fetch(`${BASE}/api/threads/${threadId}/messages/delivered-image-reply-message/file`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ path: pathToFileURL(join(home, "Downloads", "sideboard.png")).href }),
    });
    expect(saved.status).toBe(200);
    expect(await saved.text()).toBe("delivered photo bytes");
  });

  it("downloads an exact user attachment only from the private attachment store", async () => {
    const threadId = "test-linked-file-thread";
    const shared = join(home, ".tako", "attachments", "shared-notes.pdf");
    const response = await fetch(
      `${BASE}/api/threads/${threadId}/messages/user-attached-file-message/file`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ path: shared }),
      },
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("%PDF shared from the phone\n");
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toContain("Trip%20notes.pdf");
    expect(response.headers.get("content-disposition")).not.toContain(".exe");
    expect(response.headers.get("content-disposition")).not.toContain("shared-notes.pdf");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");

    expect((await api(
      "POST",
      `/api/threads/${threadId}/messages/prose-file-message/file`,
      { path: shared },
    )).status).toBe(403);
    expect((await api(
      "POST",
      `/api/threads/${threadId}/messages/user-attached-file-message/file`,
      { path: join(home, ".tako", "attachments", "different.pdf") },
    )).status).toBe(403);
    expect((await api(
      "POST",
      `/api/threads/${threadId}/messages/user-outside-file-message/file`,
      { path: join(home, ".tako", "workspaces", "test-chat-bot", "phone report.md") },
    )).status).toBe(403);
  });

  it("404s an image on a conversation that does not exist, without inventing one", async () => {
    // messagesFor caches a ThreadState for any id, so an unguarded route would let a client grow that map.
    const before = (await api("GET", "/api/bots")).body.bots.length;
    const res = await fetch(`${BASE}/api/threads/not-a-thread/messages/not-a-message/image`);
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: string }).error).toBe("no such conversation");
    expect((await api("GET", "/api/threads/not-a-thread/messages")).status).toBe(404);
    expect((await api("GET", "/api/bots")).body.bots.length).toBe(before);
  });
});

describe("resumable event stream", () => {
  const nudge = async (botId: string) => {
    const res = await api("PATCH", `/api/bots/${botId}`, { unread: true });
    expect(res.status).toBe(200);
  };

  it("hands out a cursor and numbers every frame", async () => {
    const { body } = await api("GET", "/api/bots");
    const botId = body.bots[0].id;

    const stream = await openSse(`${BASE}/api/events`);
    try {
      const hello = await stream.until((f) => f.kind === "hello");
      expect(hello.cursor).toMatch(/^[0-9a-f]{8}:\d+$/);
      expect(hello.resumed).toBe(false);

      await nudge(botId);
      await nudge(botId);
      // The PATCH response and the SSE frame travel on different sockets: wait for the frames.
      await stream.until(() => stream.frames.filter((f) => f.kind === "bot").length >= 2);
      const bots = stream.frames.filter((f) => f.kind === "bot");
      expect(bots[1].seq).toBeGreaterThan(bots[0].seq);
    } finally {
      stream.close();
    }
  });

  it("sends browser-visible heartbeats without moving the replay cursor", async () => {
    const { body } = await api("GET", "/api/bots");
    const botId = body.bots[0].id;
    const first = await openSse(`${BASE}/api/events`);
    const hello = await first.until((frame) => frame.kind === "hello");
    const [epoch, initial] = hello.cursor.split(":");
    let seq = Number(initial);
    try {
      expect(await first.until((frame) => frame.kind === "ping")).toEqual({ kind: "ping" });
      const beforeNudge = first.frames.length;
      await nudge(botId);
      const next = await first.until((frame) => frame.kind === "bot" && frame.bot?.id === botId && first.frames.indexOf(frame) >= beforeNudge);
      for (const frame of first.frames.slice(1, first.frames.indexOf(next) + 1)) {
        if (frame.kind !== "ping") expect(frame.seq).toBe(++seq);
      }
    } finally {
      first.close();
    }

    const cursor = `${epoch}:${seq}`;
    const resumed = await openSse(`${BASE}/api/events?since=${encodeURIComponent(cursor)}`);
    try {
      expect((await resumed.until((frame) => frame.kind === "hello")).resumed).toBe(true);
    } finally {
      resumed.close();
    }
  });

  it("replays exactly what a disconnected client missed", async () => {
    const { body } = await api("GET", "/api/bots");
    const botId = body.bots[0].id;

    const first = await openSse(`${BASE}/api/events`);
    const hello = await first.until((f) => f.kind === "hello");
    await nudge(botId);
    const seen = await first.until((f) => f.kind === "bot");
    first.close();
    // A real client advances its cursor as frames arrive: resume from the last frame it saw.
    const cursor = `${hello.cursor.split(":")[0]}:${seen.seq}`;

    await nudge(botId);
    await nudge(botId);
    await nudge(botId);

    const resumed = await openSse(`${BASE}/api/events?since=${encodeURIComponent(cursor)}`);
    try {
      const back = await resumed.until((f) => f.kind === "hello");
      expect(back.resumed).toBe(true);
      await resumed.until((f) => f.kind === "bot" && f.seq === seen.seq + 3);
      const replayed = resumed.frames.filter((f) => f.kind === "bot").map((f) => f.seq);
      expect(replayed).toEqual([seen.seq + 1, seen.seq + 2, seen.seq + 3]);
    } finally {
      resumed.close();
    }
  });

  it("resumes a browser EventSource through Last-Event-ID alone", async () => {
    const { body } = await api("GET", "/api/bots");
    const botId = body.bots[0].id;

    const first = await openSse(`${BASE}/api/events`);
    const hello = await first.until((f) => f.kind === "hello");
    first.close();
    await nudge(botId);

    // the id: field is what a browser echoes back on its own reconnect
    const resumed = await openSse(`${BASE}/api/events`, { "last-event-id": hello.cursor });
    try {
      expect((await resumed.until((f) => f.kind === "hello")).resumed).toBe(true);
      await resumed.until((f) => f.kind === "bot");
    } finally {
      resumed.close();
    }
  });

  it("prefers a newer Last-Event-ID over the EventSource URL's stale cursor", async () => {
    const { body } = await api("GET", "/api/bots");
    const botId = body.bots[0].id;

    const first = await openSse(`${BASE}/api/events`);
    const hello = await first.until((frame) => frame.kind === "hello");
    await nudge(botId);
    const seen = await first.until((frame) => frame.kind === "bot" && frame.bot?.id === botId);
    first.close();
    await nudge(botId);

    // Native EventSource reconnects reuse their original URL and add Last-Event-ID for the newest numbered frame.
    const resumed = await openSse(
      `${BASE}/api/events?since=${encodeURIComponent(hello.cursor)}`,
      { "last-event-id": `${hello.cursor.split(":")[0]}:${seen.seq}` },
    );
    try {
      expect((await resumed.until((frame) => frame.kind === "hello")).resumed).toBe(true);
      const nudged = await resumed.until((frame) => frame.kind === "bot" && frame.bot?.id === botId).catch(() => undefined);
      const replayed = resumed.frames.filter((frame) => frame.seq !== undefined);
      const got = `resumed after ${seen.seq}, replayed ${JSON.stringify(replayed.map((frame) => [frame.seq, frame.kind]))}`;
      expect(replayed[0]?.seq, got).toBe(seen.seq + 1);
      expect(nudged?.seq, got).toBeGreaterThan(seen.seq);
    } finally {
      resumed.close();
    }
  });

  it("keeps delivering everything else when a client declines screen frames", async () => {
    const { body } = await api("GET", "/api/bots");
    const botId = body.bots[0].id;

    const stream = await openSse(`${BASE}/api/events?screens=off`);
    try {
      expect((await stream.until((f) => f.kind === "hello")).resumed).toBe(false);
      await nudge(botId);
      await stream.until((f) => f.kind === "bot");
      expect(stream.frames.some((f) => f.kind === "screen")).toBe(false);
    } finally {
      stream.close();
    }
  });

  it("refuses a cursor it cannot honour instead of replaying the wrong run", async () => {
    for (const cursor of ["deadbeef:1", "not-a-cursor", "12345678:999999"]) {
      const stream = await openSse(`${BASE}/api/events?since=${encodeURIComponent(cursor)}`);
      try {
        const hello = await stream.until((f) => f.kind === "hello");
        expect(hello.resumed).toBe(false);
      } finally {
        stream.close();
      }
    }
  });
});
