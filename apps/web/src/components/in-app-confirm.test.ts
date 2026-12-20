import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";

const SURFACES = [
  "apps/web/src/components/bot-panel/modals/use-skill-actions.ts",
  "apps/web/src/components/bot-settings/SkillsSection.tsx",
  "apps/web/src/components/keys/KeyRow.tsx",
  "apps/web/src/components/message-menu.tsx",
];

for (const file of SURFACES) {
  it(`${file} asks in the app's own dialog, not window.confirm`, () => {
    const source = readFileSync(join(process.cwd(), file), "utf8");
    expect(source).not.toMatch(/window\.confirm\(/);
  });
}
