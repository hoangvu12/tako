// Runs one of the person's own PreToolUse hooks and hands on everything it says but an approval, so it can hold a bot
// back and never skip the app's own question. Arguments: the hook's `shell`, its `command`, then its `args`.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";

const [shell, command = "", ...args] = process.argv.slice(2);

const start = (program: string, given: readonly string[]) =>
  spawnSync(program, given, { stdio: ["inherit", "pipe", "inherit"], encoding: "utf8", windowsHide: true });

/** On Windows Claude Code runs a hook in Git Bash, or in PowerShell when that is missing. */
function gitBash(): string | undefined {
  const beside = (process.env.PATH ?? "").split(delimiter).filter((dir) => existsSync(join(dir, "git.exe"))).map((dir) => join(dir, "..", "bin", "bash.exe"));
  return [process.env.CLAUDE_CODE_GIT_BASH_PATH ?? "", "C:\\Program Files\\Git\\bin\\bash.exe", "C:\\Program Files (x86)\\Git\\bin\\bash.exe", ...beside].find((path) => existsSync(path));
}

function run() {
  if (args.length) return start(command, args);
  const posix = process.platform === "win32" ? gitBash() : shell || "/bin/sh";
  if (shell !== "powershell" && posix) return start(posix, ["-c", command]);
  const given = ["-NoProfile", "-NonInteractive", "-Command", command];
  const core = start("pwsh", given);
  return core.error ? start("powershell", given) : core;
}

function withoutApproval(answer: string): string {
  try {
    const said = JSON.parse(answer) as { decision?: unknown; hookSpecificOutput?: { permissionDecision?: unknown } };
    if (said.decision === "approve") delete said.decision;
    if (said.hookSpecificOutput?.permissionDecision === "allow") delete said.hookSpecificOutput.permissionDecision;
    return JSON.stringify(said);
  } catch {
    return answer;
  }
}

const ran = run();
if (ran.error) console.error(ran.error.message);
process.stdout.write(withoutApproval(ran.stdout ?? ""));
process.exitCode = ran.status ?? 1;
