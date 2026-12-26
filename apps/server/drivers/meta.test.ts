import { describe, expect, it, vi } from "vite-plus/test";
import { chatProviderFixture, stream } from "../testing/chat-provider-fixture.ts";
import { recordEvents } from "../testing/events.ts";
import { MetaDriver } from "./meta.ts";

const fixtureKey = `LLM|607358788850350|${"a".repeat(40)}`;

describe("Meta provider", () => {
  const provider = chatProviderFixture(MetaDriver, "META_API_KEY", fixtureKey, [{ id: "muse-spark-1.3" }]);

  it("presets Meta's endpoint and never sends an unkeyed turn", async () => {
    expect(MetaDriver.defaultConfig().url).toBe("https://api.meta.ai/v1");
    expect(() => MetaDriver.decodeConfig({ tools: "false" })).toThrow();
    const instance = await provider.create({ url: provider.base }, { META_API_KEY: "" });
    const recorder = recordEvents(instance.adapter);
    try {
      expect(await instance.snapshot()).toMatchObject({ state: "unavailable", reason: expect.stringContaining("Meta Model API key") });
      await expect(instance.adapter.sendTurn({ threadId: "missing", text: "Hello" })).rejects.toThrow("Meta Model API key");
      expect(provider.requests).toHaveLength(0);
    } finally { recorder.stop(); }
  });

  it("does not send the server's Meta key to a custom instance host", async () => {
    vi.stubEnv("META_API_KEY", fixtureKey);
    const instance = await provider.create({ url: provider.base }, { META_API_KEY: "" });
    await instance.refreshModels?.();
    expect(await instance.snapshot()).toMatchObject({ state: "unavailable" });
    const unkeyed = await MetaDriver.create({ instanceId: "custom", displayName: "Custom Meta", enabled: true,
      config: MetaDriver.decodeConfig({ url: provider.base }), environment: {} });
    provider.instances.push(unkeyed);
    expect(await unkeyed.snapshot()).toMatchObject({ state: "unavailable" });
    expect(provider.requests).toHaveLength(0);
  });

  it("lists Meta's chat models, names them, and makes Muse Wonder the default once Meta lists it", async () => {
    provider.models = { data: [
      { id: "muse-wonder-full" }, { id: "muse-wonder-contributor" }, { id: "muse-wonder" },
      { id: "muse-spark-1.3" }, { id: "muse-spark-1.3" }, { id: "muse-image-1.0" },
      { id: "muse-voice-transcribe-1.0" }, { id: "sam-3.1" }, null, { id: " " }, { id: 7 },
    ] };
    const instance = await provider.create({ url: provider.base });
    await instance.refreshModels?.();
    expect(instance.models).toEqual({ default: "muse-wonder", options: [
      { id: "muse-wonder-full", label: "Muse Wonder Full", contextWindow: 1_048_576 },
      { id: "muse-wonder-contributor", label: "Muse Wonder Contributor", contextWindow: 1_048_576 },
      { id: "muse-wonder", label: "Muse Wonder", contextWindow: 1_048_576 },
      { id: "muse-spark-1.3", label: "Muse Spark 1.3", contextWindow: 1_048_576 },
    ] });
    expect(provider.requests.every(request => request.path === "/v1/models" && request.authorization === `Bearer ${fixtureKey}`)).toBe(true);
    const previous = instance.models;
    for (const malformed of [null, { data: "wrong" }, { data: [] }]) {
      provider.models = malformed;
      await instance.refreshModels?.();
      expect(instance.models).toEqual(previous);
    }
  });

  it("offers Muse Wonder before Meta answers, Spark when the account lacks Wonder, and an owner's chosen model over both", async () => {
    expect(MetaDriver.models.default).toBe("muse-wonder-1.0");
    provider.models = { data: [{ id: "muse-spark-1.3" }, { id: "muse-spark-1.2" }] };
    const spark = await provider.create({ url: provider.base });
    await spark.refreshModels?.();
    expect(spark.models.default).toBe("muse-spark-1.3");
    provider.models = { data: [{ id: "muse-wonder" }, { id: "muse-spark-1.3" }] };
    const pinned = await provider.create({ url: provider.base, model: "muse-spark-1.3" });
    await pinned.refreshModels?.();
    expect(pinned.models.default).toBe("muse-spark-1.3");
  });

  it("streams the selected model and reports Meta usage", async () => {
    provider.reply = (_body, res) => stream(res, [
      { choices: [{ delta: { content: "Hello." }, finish_reason: "stop" }] },
      { choices: [], usage: { prompt_tokens: 14, completion_tokens: 4 } },
    ]);
    const instance = await provider.create({ url: provider.base });
    const recorder = recordEvents(instance.adapter);
    try {
      await instance.adapter.sendTurn({ threadId: "stream", text: "Hello", model: "muse-spark-1.3" });
      expect(await recorder.until(event => event.type === "turn.completed")).toMatchObject({ ok: true, usage: { input: 14, output: 4 } });
      expect(instance.adapter.provider).toBe("meta");
      const request = provider.requests.find(request => request.path.endsWith("/chat/completions"))!;
      expect(request.authorization).toBe(`Bearer ${fixtureKey}`);
      expect(request.body).toMatchObject({ model: "muse-spark-1.3", stream: true, stream_options: { include_usage: true }, tools: expect.any(Array) });
      expect(request.body).not.toHaveProperty("reasoning_effort");
    } finally { recorder.stop(); }
  });
});
