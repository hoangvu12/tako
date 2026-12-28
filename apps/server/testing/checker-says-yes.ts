import { writeFileSync } from "node:fs";
import { join } from "node:path";

export function checkerSaysYes(dir: string): { FAKE_CLAUDE_TEXT_ROUTES: string; FAKE_CLAUDE_VERSION: string } {
  const answers = join(dir, "checker-answers.json");
  writeFileSync(answers, JSON.stringify({ neverAskRules: JSON.stringify({ decision: "allow", why: "The person asked for it.", rule: null }) }));
  return { FAKE_CLAUDE_TEXT_ROUTES: answers, FAKE_CLAUDE_VERSION: "2.1.296" };
}
