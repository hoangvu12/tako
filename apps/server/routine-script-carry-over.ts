import { RUN_COMMAND_MAX_SECONDS } from "./drivers/agents-device-tools.ts";

const APP_CALL = "const app = (app, action, input) => tako(\"run_app_action\", { app, action, input });";
const CALLS_APP = /(?<![\w.$])app\s*\(/, NAMES_APP = /\b(?:const|let|var|function)\s+app\b/;
const inShell = (command: string) => process.platform === "win32"
  ? `& cmd.exe /d /s /c '"${command.replaceAll("'", "''")}"'`
  : `/bin/sh -c '${command.replaceAll("'", `'\\''`)}'`;

const commandScript = (command: string, { posts, savesFile }: { posts: boolean; savesFile: boolean }) => `const said = await tako("run_command", ${JSON.stringify({ command: inShell(command), timeout_seconds: RUN_COMMAND_MAX_SECONDS })});
const printed = (said.split("--- stdout ---\\n")[1] ?? "").split("\\n--- stderr ---")[0].trim();
let wake;
try { wake = JSON.parse(printed.split("\\n").at(-1)).wakeAgent; } catch {}
const news = typeof wake === "boolean" ? printed.split("\\n").slice(0, -1).join("\\n") : printed;
if (wake === false) return ${savesFile && !posts ? "{ onlySave: news }" : "undefined"};
return ${posts ? "news" : "wake === true ? `${news}\\n${new Date().toISOString()}` : news"};`;

export function probeWithTheOneKindOfScript(probe: unknown): unknown {
  if (!probe || typeof probe !== "object") return probe;
  const { kind, command, code, access: _access, ...rest } = probe as { kind?: unknown; command?: unknown; code?: unknown; access?: unknown; post?: unknown };
  if (kind === "script" && typeof command === "string") return { ...rest, kind, code: commandScript(command, { posts: rest.post === true, savesFile: "saveTo" in rest }) };
  if (typeof code === "string" && (kind === "apps" || (kind === "event" && CALLS_APP.test(code) && !NAMES_APP.test(code) && !code.includes("tako(")))) return { ...rest, kind: kind === "apps" ? "script" : kind, code: `${APP_CALL}\n${code}` };
  return probe;
}
