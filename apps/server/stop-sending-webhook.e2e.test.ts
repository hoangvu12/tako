import { expect, it } from "vite-plus/test";
import { launchVerificationServer } from "../../scripts/control-tako.ts";

it("stops a webhook whose message the person doesn't want again, and says so in the chat", async () => {
  const fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_TOOL_CALLS: "[]", FAKE_CLAUDE_REPLIES: JSON.stringify(["Ada asked for a price."]) });
  const { url } = fixture.info;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(url + path, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() as any };
  };
  try {
    const { bot } = (await api("POST", "/api/bots", { name: "Pepper" })).body;
    const { webhook, credential } = (await api("POST", "/api/webhooks", { name: "Sales form", prompt: "Draft a follow-up.", botId: bot.id })).body;
    const deliver = () => fetch(credential.url, { method: "POST", headers: { authorization: `Bearer ${credential.secret}`, "content-type": "application/json" }, body: JSON.stringify({ lead: "Ada" }) });
    const messages = async () => (await api("GET", `/api/threads/${bot.threadId}/messages?limit=50`)).body.messages as any[];
    expect((await deliver()).status).toBe(202);
    await expect.poll(async () => (await messages()).some((message) => message.automation), { timeout: 40_000 }).toBe(true);
    const message = (await messages()).find((one) => one.automation);
    expect((await api("POST", "/api/proactive/stop", { threadId: bot.threadId, messageId: message.id })).status).toBe(200);
    expect((await api("GET", "/api/webhooks")).body.webhooks.find((one: any) => one.id === webhook.id).enabled).toBe(false);
    expect((await messages()).at(-1)?.tool?.name).toBe("notice: Paused “Sales form”. I won't send these again unless you ask.");
    expect((await deliver()).status).toBe(409);
  } finally {
    await fixture.close();
  }
}, 120_000);
