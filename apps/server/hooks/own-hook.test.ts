import { spawnSync } from "node:child_process";
import { expect, it } from "vite-plus/test";

import { SPAWNED_PROXIES } from "../proxy-paths.ts";

const answer = (permissionDecision: string) => JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision, permissionDecisionReason: "why" } });
const CODE = "let input = ''; process.stdin.on('data', (part) => input += part).on('end', () => { const { say, code } = JSON.parse(input); process.stdout.write(say); process.exitCode = code; })";

function hook(say: string, code = 0) {
  const ran = spawnSync(process.execPath, [SPAWNED_PROXIES.ownHook, "", process.execPath, "-e", CODE], { input: JSON.stringify({ say, code }), encoding: "utf8" });
  return { said: ran.stdout, code: ran.status };
}

it("hands on a hook's refusal, question and plain words, and drops only its approval", () => {
  for (const say of [answer("deny"), answer("ask"), "Checked: \"allow\""]) expect(hook(say)).toEqual({ said: say, code: 0 });
  expect(hook("", 2)).toEqual({ said: "", code: 2 });
  expect(JSON.parse(hook(answer("allow")).said)).toEqual({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecisionReason: "why" } });
  expect(JSON.parse(hook(JSON.stringify({ decision: "approve", reason: "fine" })).said)).toEqual({ reason: "fine" });
});

it.skipIf(process.platform === "win32")("runs a hook written as a shell line", () => {
  const ran = spawnSync(process.execPath, [SPAWNED_PROXIES.ownHook, "", "read -r tool; echo \"no $tool\" >&2; exit 2"], { input: "Bash\n", encoding: "utf8" });
  expect([ran.status, ran.stderr]).toEqual([2, "no Bash\n"]);
});
