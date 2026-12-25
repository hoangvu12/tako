import { describe, expect, it } from "vite-plus/test";

import { agentsServerEnv } from "../agents-turn.ts";
import { availableTools, fullInputSchema } from "./agents-catalog.ts";
import { catalogProfileFromEnv } from "./agents-catalog-profile.ts";

const sessionSearch = (env: Record<string, string>) => availableTools(catalogProfileFromEnv(env)).find((tool) => tool.name === "session_search")!;

describe("session_search and other bots' chats", () => {
  it("lists bot only for a bot that may read other bots' chats", () => {
    const off = sessionSearch({});
    expect(Object.keys(off.inputSchema.properties ?? {})).not.toContain("bot");
    expect(off.description).not.toContain("read other bots' chats");
    const on = sessionSearch({ TAKO_READS_OTHER_CHATS: "1" });
    expect(Object.keys(on.inputSchema.properties ?? {})).toContain("bot");
    expect(on.description).toContain("You may also read other bots' chats, read-only");
  });

  it("holds every call to the full schema, so the server, not the list, refuses a read that is off", () => {
    expect(Object.keys((fullInputSchema("session_search") as { properties: object }).properties)).toContain("bot");
  });

  it("is on unless the person turned it off", () => {
    const env = (readsOtherChats: boolean | undefined) => agentsServerEnv({
      threadId: "th", bot: { id: "b", readsOtherChats } as never, teamComputer: false,
      host: { skillAuthoring: false, voiceNotes: false, x: false, research: false },
    }, { generation: "g", depth: 0, skillAuthoring: false }, () => "token", "http://127.0.0.1:9").TAKO_READS_OTHER_CHATS;
    expect(env(true)).toBe("1");
    expect(env(undefined)).toBe("1");
    expect(env(false)).toBe("0");
  });
});
