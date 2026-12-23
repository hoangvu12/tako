import { botFile, computerFile } from "../mac-control/files.ts";
import { createMacControl, type MacControlDeps } from "../mac-control/host.ts";
import { harnessMcpTokenEnv } from "../harness-mcp-token.ts";
import { AGENTS_NODE_FLAG, SPAWNED_PROXIES } from "../proxy-paths.ts";
import type { SessionRegistry } from "../sessions.ts";
import type { BotRecord } from "../store.ts";
import type { PromptPart } from "../system-prompt.ts";

type Turn = { botId: string; threadId: string; generation: string };

export interface DevicesDeps extends Pick<MacControlDeps, "dataDir" | "offered" | "enabled" | "setEnabled" | "ownerOrAdmin" | "active" | "log" | "ownsTurn"> {
  sessions: Pick<SessionRegistry, "isLive">;
  bot(id: string): BotRecord | null | undefined;
  fileRoots(botId: string, threadId: string): string[];
  attachmentsDir: string;
  attachmentInThread(threadId: string, path: string): boolean;
  /** Where the bot's cloud computer runs: the docker arguments that reach it and its container. */
  computer(bot: BotRecord): { dockerArgs(args: string[]): string[]; container: string } | null;
  run(args: string[], timeoutMs: number): Promise<{ stdout: string }>;
  mint(botId: string, turn: { threadId: string; generation: string }): string;
  harnessUrl: string;
}

export function createDevices(deps: DevicesDeps) {
  const mac = createMacControl({
    ...deps,
    live: (auth) => auth.kind !== "session" || deps.sessions.isLive(auth.session.id),
    openFile: (turn, source) => botFile({ roots: deps.fileRoots(turn.botId, turn.threadId), attachmentsDir: deps.attachmentsDir, attachmentInThread: (path) => deps.attachmentInThread(turn.threadId, path) }, source),
    computerFile: (botId, source) => {
      const bot = deps.bot(botId);
      const place = bot ? deps.computer(bot) : null;
      if (!place) return Promise.reject(new Error("this bot has no cloud computer"));
      return computerFile((args) => deps.run(place.dockerArgs(args), 90_000), place.container, source);
    },
  });
  return {
    integration(bot: BotRecord, turn: { threadId: string; generation: string }) {
      return mac.mounts(bot, { botId: bot.id, ...turn }) ? {
        command: process.execPath, args: [SPAWNED_PROXIES.harnessMcp, "device"],
        env: { ...AGENTS_NODE_FLAG, [harnessMcpTokenEnv("device")]: deps.mint(bot.id, turn), DUSK_HARNESS_URL: deps.harnessUrl },
      } : null;
    },
    promptPart: (bot: BotRecord, mounted: boolean, turn: Turn): PromptPart => (mounted ? mac.promptPart(bot, turn) : { id: "mac", label: "Your Mac", text: "" }),
    previewParts: (bot: BotRecord, offered: boolean): PromptPart[] => (offered ? [mac.previewPart(bot)] : []),
    async handle(body: unknown, capability: Turn, assertActive: () => void) {
      const request = (body ?? {}) as { method?: unknown; params?: unknown };
      if (request.method === "tools/list") {
        assertActive();
        return { tools: mac.tools(capability), instructions: mac.instructions() };
      }
      if (request.method !== "tools/call") throw Object.assign(new Error("unsupported device method"), { status: 400 });
      return mac.call(request.params, capability, assertActive);
    },
    routes: mac.routes,
    close: mac.close,
  };
}
