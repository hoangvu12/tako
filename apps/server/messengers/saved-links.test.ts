import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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

describe("chat apps connected before", () => {
  it("keeps which conversations are listened to", () => {
    new MessengerState(dataDir).setListening("telegram:nova:-5", true);
    expect(new MessengerState(dataDir).listens("telegram:nova:-5")).toBe(true);
  });
});

describe("a disk that fails to read a file for a moment", () => {
  function refuseReading(file: string): () => void {
    renameSync(file, `${file}.kept`);
    if (process.platform === "win32") mkdirSync(file);
    else symlinkSync(file, file);
    return () => { rmSync(file, { recursive: true }); renameSync(`${file}.kept`, file); };
  }

  it("keeps the saved tokens, and saves nothing over them meanwhile", () => {
    const link = { botId: "nova", platform: "telegram" as const, token: "t".repeat(20), account: { id: "1", username: "nova", name: "Nova" }, allowed: [], connectedAt: 1 };
    const open = () => new MessengerSecretStore({ dataDir, key: { get: () => KEY, peek: () => KEY } });
    open().put(link);
    const store = open();
    const readAgain = refuseReading(join(dataDir, MESSENGER_SECRETS_FILE));
    expect(store.ready()).toBe(false);
    expect(() => store.put({ ...link, botId: "mira" })).toThrow("Try again in a moment");
    readAgain();
    expect(store.links()).toEqual([link]);
  });

  it.each([MESSENGER_SECRETS_FILE, MESSENGER_STATE_FILE])("answers on Telegram again, from where it stopped, once %s can be read", async (name) => {
    const token = "7000001:AAH" + "x".repeat(32);
    const fake = await startFakeTelegram({ token });
    const rig = chatAppRig({ env: { TAKO_TELEGRAM_API_URL: fake.origin, TAKO_TELEGRAM_POLL_SECONDS: "0.05" } });
    try {
      await rig.host.connect(rig.bot.id, "telegram", token);
      fake.message({ from: { id: 777, first_name: "Mallory" }, text: "hello" });
      const file = join(rig.dataDir, MESSENGER_STATE_FILE);
      const offset = () => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).offsets[rig.bot.id] : undefined);
      await expect.poll(offset).toBeGreaterThan(0);
      const readTo = offset();
      await rig.host.stop();
      const readAgain = refuseReading(join(rig.dataDir, name));
      await rig.restart();
      expect(rig.status("telegram").state).toBe("not_connected");
      readAgain();
      fake.calls.length = 0;
      await expect.poll(() => rig.status("telegram").state, { timeout: 10_000 }).toBe("online");
      expect(fake.sent("getUpdates")[0]!.params.offset).toBe(readTo);
    } finally {
      await rig.close();
      await fake.close();
    }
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
