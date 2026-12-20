import { describe, expect, it } from "vite-plus/test";

import { toolErrorClass } from "../../packages/shared/usage-signals.ts";
import { toolErrorLine } from "./usage-trace/detail.ts";

describe("tool error class", () => {
  it.each([
    ["Navigation timeout of 30000 ms exceeded", "timeout"],
    ["Timed out after 20s waiting for the page", "timeout"],
    ["The app needs Screen Recording permission", "permission"],
    ["EACCES: permission denied, open '/x'", "permission"],
    ["No element matches #submit.", "not_found"],
    ["Frame with the given id was not found: 12", "not_found"],
    ["Invalid arguments: expected string at path url", "schema_invalid"],
    ["MCP error -32602: Invalid params", "schema_invalid"],
    ["\"ref\" is required", "schema_invalid"],
    ["Unknown tool: browser_flyto", "schema_invalid"],
    ["net::ERR_NAME_NOT_RESOLVED at https://x.example", "network"],
    ["connect ECONNREFUSED 127.0.0.1:9222", "network"],
    ["The page shows a human check (cloudflare_turnstile).", "bot_wall"],
    ["Sorry, you have been blocked", "bot_wall"],
    ["This tab's page crashed. Reload it or open it again.", "crashed"],
    ["The browser connection closed (pipe) before Page.navigate answered.", "crashed"],
    ["something odd", "other"],
    [undefined, "other"],
    ["Exit code 1", "exit_code"],
    ["Exit code 1: grep: no match in notes.txt", "exit_code"],
    ["Exit code 2: ls: /nope: No such file or directory", "exit_code"],
    ["exit code 1: Permission denied (publickey).", "exit_code"],
    ["Exit code 127: zsh: command not found: jq", "not_found"],
    ["exit code 1: jq : The term 'jq' is not recognized as the name of a cmdlet, function, script file", "not_found"],
    ["Exit code 143: Command timed out after 2m 0s", "timeout"],
    ["Exit code 124: timeout: sending signal TERM to command 'make'", "timeout"],
    ["The command was stopped: it ran past its 60-second limit.", "timeout"],
    ["Exit code 1: ls: Desktop: Operation not permitted", "permission"],
    ["Exit code 1: Access to the path 'C:\\Users\\a\\x' is denied.", "permission"],
  ])("%s -> %s", (text, kind) => expect(toolErrorClass(text)).toBe(kind));
});

describe("tool error line", () => {
  it.each([
    ["Exit code 1\ngrep: notes.txt: no match\nmore", "Exit code 1: grep: notes.txt: no match"],
    ["exit code 2\n--- stdout ---\npartial\n--- stderr ---\nls: x: No such file or directory", "exit code 2: ls: x: No such file or directory"],
    ["exit code 1\n(no output)", "exit code 1"],
    [JSON.stringify({ output: "zsh: command not found: jq\n", exitCode: 127 }, null, 2), "Exit code 127: zsh: command not found: jq"],
    [JSON.stringify([{ type: "text", text: "No element matches @e12. Take a new snapshot." }], null, 2), "No element matches @e12. Take a new snapshot."],
    [JSON.stringify({ ok: false, result: "Navigation timeout of 30000 ms exceeded" }, null, 2), "Navigation timeout of 30000 ms exceeded"],
    [JSON.stringify({ message: "tool call failed: connect ECONNREFUSED" }, null, 2), "tool call failed: connect ECONNREFUSED"],
    [`{\n  "output": "${"x".repeat(40)}\\nTimed out waiting",\n  "exitCode": 1\n[… preview shortened]`, `${"x".repeat(40)}`],
    ["The page crashed.", "The page crashed."],
  ])("%j", (output, line) => expect(toolErrorLine(output)).toBe(line));
});

