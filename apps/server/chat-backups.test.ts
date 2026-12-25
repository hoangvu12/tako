import { describe, expect, it } from "vite-plus/test";
import { chatBackups } from "./chat-backups.ts";
import { OpenAICompatDriver } from "./drivers/openai-compat.ts";

describe("chatBackups", () => {
  it("keeps the bot's order and only enabled chat-completions engines with a model", () => {
    const complete = async () => { throw new Error("unused"); };
    const engine = (instanceId: string, extra: object = {}) => ({ instanceId, driverKind: instanceId, adapter: { chatCompletion: complete }, ...extra });
    const engines: Record<string, unknown> = {
      groq: engine("groq"), claude: engine("claude", { adapter: {} }), off: engine("off", { enabled: false }),
      mistral: engine("mistral", { enabled: true }), self: engine("self"),
    };
    const picked = chatBackups(
      [{ instanceId: "self", model: "m" }, { instanceId: "claude", model: "opus" }, { instanceId: "mistral", model: "mistral-large" }, { instanceId: "off", model: "x" },
        { instanceId: "gone", model: "y" }, { instanceId: "groq", model: " " }, { instanceId: "groq", model: "llama" }],
      (id) => engines[id] as never, (id) => `AI ${id}`, "self");
    expect(picked.map(({ name, model }) => ({ name, model }))).toEqual([{ name: "AI mistral", model: "mistral-large" }, { name: "AI groq", model: "llama" }]);
  });

  it.each([
    { url: "https://ai.example.test/v1", model: "llava", sees: true },
    { url: "https://ai.example.test/v1", model: "deepseek-chat", sees: false },
    { url: "http://192.168.1.50/v1", model: "llava", sees: false },
  ])("goes by the backup's own address and model for pictures: $model at $url", async ({ url, model, sees }) => {
    const backup = await OpenAICompatDriver.create({ instanceId: "backup", displayName: "Backup", enabled: true, config: { url, apiKeyEnv: "BACKUP_KEY" }, environment: { BACKUP_KEY: "key" } });
    try {
      expect(chatBackups([{ instanceId: "backup", model }], () => backup, () => "Backup", "self")).toMatchObject([{ model, seesImages: sees }]);
    } finally {
      await backup.dispose();
    }
  });
});
