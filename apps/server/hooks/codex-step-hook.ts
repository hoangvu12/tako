import { connect } from "node:net";

/** Codex ignores a printed answer once the shell's startup file (.zshenv) has printed anything before it (0.180.0):
 * https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/hooks/src/events/pre_tool_use.rs
 * On Windows it skips startup files, and PowerShell turns every failing exit code of a program into 1, which loses the reason:
 * https://learn.microsoft.com/powershell/module/microsoft.powershell.core/about/about_pwsh#-command---c */
const ANSWERS_BY_PRINTING = process.platform === "win32";

const BLOCK_WITH_REASON = 2;

const block = (why: string): never => {
  process.stderr.write(why);
  process.exit(BLOCK_WITH_REASON);
};
const refuse = (why: string): never => block(`Tako could not be asked about this step, so it did not run: ${why}`);
process.on("uncaughtException", (error) => refuse(error.message));

const tako = connect(Number(process.argv[2]), "127.0.0.1");
process.stdin.pipe(tako, { end: false });
process.stdin.on("end", () => tako.write("\n"));

let answer = "";
tako.setEncoding("utf8");
tako.on("data", (chunk) => { answer += chunk; });
tako.on("end", () => {
  if (!answer) refuse("it closed the connection.");
  const { allow, reason } = JSON.parse(answer) as { allow: boolean; reason?: string };
  if (!allow && ANSWERS_BY_PRINTING) {
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } }));
  } else if (!allow) block(reason!);
  tako.end();
  process.stdin.destroy();
});
