import { join } from "node:path";

import { takoBotCliOn } from "../drivers/tako-commands.ts";
import type { TakoTurn } from "../drivers/tako-commands-mcp.ts";
import { registerPathDir } from "../env-path.ts";
import { SPAWNED_PROXIES } from "../proxy-paths.ts";
import { installShellCommand, removeShellCommand, RETIRED_SECRET_RUN_COMMAND, SECRET_RUN_COMMAND, secretRunTokenFile, TAKO_COMMAND, takoTokenFile, writeSecretRunToken } from "../secret-run-command.ts";

export type ShellCapabilityKind = "hooks" | "secrets";

export function createEngineShellIntegrations(deps: {
  port: number;
  dataDir: string;
  mint(botId: string, threadId: string, generation: string, kind: ShellCapabilityKind): string;
  mintTako(botId: string, threadId: string, generation: string, turn: TakoTurn): string;
}) {
  const url = `http://127.0.0.1:${deps.port}`;
  const commandDir = join(deps.dataDir, "secret-run-bin");
  installShellCommand(commandDir, SECRET_RUN_COMMAND, SPAWNED_PROXIES.secretRun);
  if (takoBotCliOn()) installShellCommand(commandDir, TAKO_COMMAND, SPAWNED_PROXIES.takoCli);
  else removeShellCommand(commandDir, TAKO_COMMAND);
  removeShellCommand(commandDir, RETIRED_SECRET_RUN_COMMAND);
  registerPathDir(commandDir);
  return {
    commandDir,
    hooks: (botId: string, threadId: string, generation: string): { url: string; token: string } => ({ url, token: deps.mint(botId, threadId, generation, "hooks") }),
    secretRun(botId: string, threadId: string, generation: string): { url: string; tokenFile: string; commandDir: string } {
      const tokenFile = secretRunTokenFile(deps.dataDir, botId, threadId);
      writeSecretRunToken(tokenFile, deps.mint(botId, threadId, generation, "secrets"));
      return { url, tokenFile, commandDir };
    },
    takoCli(botId: string, threadId: string, generation: string, turn: TakoTurn): { url: string; tokenFile: string; commandDir: string } {
      const tokenFile = takoTokenFile(deps.dataDir, botId, threadId);
      writeSecretRunToken(tokenFile, deps.mintTako(botId, threadId, generation, turn));
      return { url, tokenFile, commandDir };
    },
  };
}
