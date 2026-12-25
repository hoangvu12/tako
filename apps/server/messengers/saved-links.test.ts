import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { encryptBrowserState } from "../browser-sites.ts";
import { chatAppRig } from "../testing/chat-app-rig.ts";
import { startFakeTelegram } from "../testing/fake-telegram.ts";
import { MESSENGER_SECRETS_FILE, MessengerSecretStore } from "./secrets.ts";
import { MESSENGER_STATE_FILE, MessengerState } from "./state.ts";

let dataDir: string;
beforeEach(() => { dataDir = mkdtempSync(join(tmpdir(), "tako-chat-app-links-")); });
afterEach(() => rmSync(dataDir, { recursive: true, force: true }));
const KEY = "k".repeat(64);

describe("chat apps connected before", () => {
  it("keeps a Telegram link and leaves a text-message link out without an error", () => {
    const link = { botId: "nova", token: "t".repeat(20), account: { id: "1", username: "nova", name: "Nova" }, allowed: [], connectedAt: 1 };
    writeFileSync(join(dataDir, MESSENGER_SECRETS_FILE), encryptBrowserState(JSON.stringify({ version: 1,
      links: [{ ...link, platform: "sms", accountSid: "AC1", phoneNumber: "+351000" }, { ...link, platform: "telegram", webhookSecret: "old" }] }), KEY));
    const now = new MessengerSecretStore({ dataDir, key: { get: () => KEY, peek: () => KEY } });
    expect(now.ready()).toBe(true);
    expect(now.links().map((one) => one.platform)).toEqual(["telegram"]);
    expect(now.link("nova", "telegram")).toEqual({ ...link, platform: "telegram" });
  });

  it("keeps where Telegram was read up to and which conversations are earlier chats, and drops the text-message leftovers", () => {
    const file = join(dataDir, MESSENGER_STATE_FILE);
    writeFileSync(file, JSON.stringify({ version: 1, conversations: { "telegram:nova:501": { botId: "nova", threadId: "t-old", chatId: "501" } }, offsets: { nova: 42 },
      pending: [{ sendId: "x", platform: "sms" }],
      knocks: [{ botId: "nova", platform: "telegram", id: "777", kind: "person", name: "Mallory", at: 1 }, { botId: "nova", platform: "telegram", id: "-5", kind: "chat", name: "Team", at: 1 }],
      offers: [{ id: "o", botId: "nova", platform: "sms", chatId: "+351", threadId: "t", requestId: "r", cardMessageId: "c", labels: [], at: 1 }] }));
    const state = new MessengerState(dataDir);
    expect(state.offset("nova")).toBe(42);
    expect(state.isEarlierThread("t-old")).toBe(true);
    expect(state.knocks("nova", "telegram").map((one) => one.name)).toEqual(["Team"]);
    expect(state.offers()).toEqual([]);
    state.setListening("telegram:nova:-5", true);
    expect(new MessengerState(dataDir).listens("telegram:nova:-5")).toBe(true);
    expect(JSON.parse(readFileSync(file, "utf8"))).not.toHaveProperty("pending");
  });
});

describe("one Telegram bot for one Tako bot", () => {
  it("links it to only one of two bots that connect it at the same moment", async () => {
    const token = "7000001:AAH" + "x".repeat(32);
    const fake = await startFakeTelegram({ token });
    const rig = chatAppRig({ env: { TAKO_TELEGRAM_API_URL: fake.origin, TAKO_TELEGRAM_POLL_SECONDS: "0.05" }, hostDeps: { bot: (id) => ({ id, name: id }) } });
    try {
      const tries = await Promise.allSettled(["nova", "mira"].map((bot) => rig.host.connect(bot, "telegram", token)));
      expect(tries.map((one) => one.status).sort()).toEqual(["fulfilled", "rejected"]);
      expect(tries.find((one) => one.status === "rejected")).toMatchObject({ reason: { message: expect.stringMatching(/already answers for (nova|mira)/) } });
      expect(["nova", "mira"].filter((bot) => rig.host.connected(bot).includes("telegram"))).toHaveLength(1);
    } finally {
      await rig.close();
      await fake.close();
    }
  });
});
