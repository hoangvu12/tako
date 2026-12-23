import { describe, expect, it } from "vite-plus/test";

import { botsUsingService } from "./connector-helpers";
import type { Bot, InstanceInfo } from "@/state/store";

const engine = (instanceId: string, composioMcp: boolean) =>
  ({ instanceId, capabilities: { composioMcp } }) as unknown as InstanceInfo;
const bot = (id: string, fields: Partial<Bot> = {}) =>
  ({ id, name: id, modelSelection: { instanceId: "claude" }, ...fields }) as unknown as Bot;

describe("bots that use a connected app", () => {
  it("names visible bots on an engine that mounts the tools and whose grant reaches the app", () => {
    const instances = [engine("claude", true), engine("grok", false)];
    const bots = [
      bot("scout"), bot("quiet", { composio: false }), bot("ghost", { hidden: true }),
      bot("grok", { modelSelection: { instanceId: "grok" } as Bot["modelSelection"] }),
      bot("narrow", { connectorTools: { gmail: { tools: "*" } } as Bot["connectorTools"] }),
    ];
    expect(botsUsingService(bots, instances, "gmail").map((entry) => entry.id)).toEqual(["scout", "narrow"]);
  });
});
