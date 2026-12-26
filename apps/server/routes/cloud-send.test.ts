import { describe, expect, it } from "vite-plus/test";
import { createCloudSendRoutes } from "./cloud-send.ts";

describe("what a move asks of a server", () => {
  const ask = async (route: ReturnType<typeof createCloudSendRoutes>, path: string, method = "GET", body: unknown = undefined) => {
    let answered: { status: number; body: any } | undefined;
    await route({ path: path.split("?")[0], method, url: new URL(`http://127.0.0.1${path}`), req: {} as never, res: { setHeader() {} },
      json: (_res: unknown, status: number, value: unknown) => { answered = { status, body: value }; }, readBody: async () => body } as never);
    return answered!;
  };
  const twoBots = () => createCloudSendRoutes({
    appVersion: "0.1.120",
    bots: () => [{ id: "bot-00000001", threadId: "thread-0001", name: "Yuki", soul: "Be brief." } as never, { id: "bot-00000002", threadId: "thread-0002", name: "Kit", soul: "Plan." } as never],
  });

  it("one item's comparison, to record it as soon as it went", async () => {
    const one = await ask(twoBots(), "/api/cloud-send?bot=bot-00000002&item=bot%3Abot-00000002");
    expect(one.body.items.map((item: { key: string }) => item.key)).toEqual(["bot:bot-00000002"]);
    expect((await ask(twoBots(), "/api/cloud-send")).status, "a move always names its bot").toBe(400);
  });

  it("the bot's routines and its own fields, along with it", async () => {
    const routine = { id: "r1", name: "Morning", prompt: "Report.", target: "bot", botId: "bot-00000001", runOn: "here", enabled: true, schedule: { type: "daily", time: "09:00", weekdays: [1] },
      durationMinutes: 15, nextRunAt: null, createdAt: 1, updatedAt: 1 };
    const route = createCloudSendRoutes({ appVersion: "0.1.120", bots: () => [{ id: "bot-00000001", threadId: "thread-0001", name: "Yuki", soul: "Be brief.", pinned: true } as never],
      move: { dataDir: "/data", profileScope: () => null, store: { bots: [], bot: () => undefined } as never, routines: () => ({ listRoutines: () => [routine], listRuns: () => [], adopt() {} }) as never,
        webhooks: () => null, instanceExists: () => true, owner: () => false,
        aboutMe: () => "", saveAboutMe() {} } });
    const moved = (await ask(route, "/api/cloud-send?bot=bot-00000001")).body.items;
    expect(moved.map((item: { key: string }) => item.key)).toContain("routine:r1");
    expect(moved.find((item: { kind: string }) => item.kind === "bot").parts.pinned).toMatch(/^[a-f0-9]{24}$/u);
  });
});
