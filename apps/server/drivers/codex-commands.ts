import type { CodexAppServer } from "./codex-app-server-pool.ts";
import type { EngineCommand, EngineCommands } from "./engine-commands.ts";

const TERMINALS_TIMEOUT_MS = 5_000;
const POSIX_SHELL = /^(?:\S*\/)?(?:ba|z|da|k)?sh -l?c ([\s\S]+)$/;
const WINDOWS_SHELL = /^(?:"[^"]*|\S*)(?:powershell|pwsh)(?:\.exe)?"?(?: -\w+)*? -Command ([\s\S]+)$/i;

/** The script inside the shell call Codex reports, `/bin/zsh -lc 'pnpm test'`. */
export function unwrappedCommand(command: string): string {
  const posix = POSIX_SHELL.exec(command)?.[1];
  if (posix) return singlePosixWord(posix) ?? command;
  const windows = WINDOWS_SHELL.exec(command)?.[1];
  return windows ? /^(["'])([\s\S]*)\1$/.exec(windows)?.[2] ?? windows : command;
}

function singlePosixWord(text: string): string | null {
  const PART = /'([^']*)'|"((?:[^"\\]|\\[\s\S])*)"|\\([\s\S])|([^\s'"\\]+)/y;
  let word = "";
  while (PART.lastIndex < text.length) {
    const part = PART.exec(text);
    if (!part) return null;
    word += part[1] ?? part[2]?.replace(/\\([$`"\\\n])/g, "$1") ?? part[3] ?? part[4];
  }
  return word;
}

interface Item { nativeThreadId: string; threadId: string; command: string; processId: string | null; running: EngineCommand | null }

export function codexCommands(engine: EngineCommands) {
  const start = (server: CodexAppServer, id: string, item: Item): EngineCommand => engine.start({
    threadId: item.threadId, command: item.command, startedAt: Date.now(),
    stop: async () => {
      const at = { threadId: item.nativeThreadId };
      try {
        // Codex 0.179.0 leaves processId null on a command that waited for approval, until the command ends.
        const processId = item.processId ?? (await server.request("thread/backgroundTerminals/list", at, TERMINALS_TIMEOUT_MS))
          .data.find((terminal: { itemId: string }) => terminal.itemId === id)?.processId;
        if (!processId) return false;
        return (await server.request("thread/backgroundTerminals/terminate", { ...at, processId }, TERMINALS_TIMEOUT_MS)).terminated === true;
      } catch {
        return false;
      }
    },
  });

  const unfinished = new WeakMap<CodexAppServer, Set<string>>();

  return {
    running: (server: CodexAppServer): boolean => (unfinished.get(server)?.size ?? 0) > 0,
    watch(server: CodexAppServer): void {
      const items = new Map<string, Item>();
      const started = new Set<string>();
      unfinished.set(server, started);
      const asked = new Map<unknown, string>();
      server.onServerMessage = ({ id, method, params: p }) => {
        if (method === "item/started" && p?.item?.type === "commandExecution") {
          started.add(p.item.id);
          const threadId = server.threads.get(p.threadId)?.takoThreadId;
          if (!threadId || typeof p.item.command !== "string") return;
          const item: Item = { nativeThreadId: p.threadId, threadId, command: unwrappedCommand(p.item.command), processId: p.item.processId ?? null, running: null };
          items.set(p.item.id, item);
          item.running = start(server, p.item.id, item);
        } else if (method === "item/commandExecution/outputDelta") {
          items.get(p.itemId)?.running?.print(String(p.delta ?? ""));
        } else if (method === "item/commandExecution/requestApproval") {
          const item = items.get(p.itemId);
          if (!item) return;
          item.running?.withdraw();
          item.running = null;
          asked.set(id, p.itemId);
        } else if (method === "serverRequest/resolved") {
          const itemId = asked.get(p.requestId), item = itemId === undefined ? undefined : items.get(itemId);
          asked.delete(p.requestId);
          if (item) item.running = start(server, itemId!, item);
        } else if (method === "item/completed" && started.delete(p?.item?.id)) {
          const running = items.get(p.item.id)?.running;
          items.delete(p.item.id);
          running?.replaceIfLonger(p.item.aggregatedOutput ?? "");
          running?.end(p.item.status === "completed" ? "done" : "failed");
        }
      };
      server.child.once("exit", () => {
        for (const { running } of items.values()) running?.end("stopped");
        items.clear();
      });
    },
  };
}
