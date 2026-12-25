import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { planShards } from "./duration-sequencer.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

export const WAITING_FOR_AN_APP_FIX = [
  "apps/web/src/components/designs/renderer.e2e.test.ts",
  "scripts/testing/advanced-mode-live.e2e.test.ts",
  "scripts/testing/trust-controls-ui.e2e.test.ts",
];
export const NEEDS_THE_BUILT_APP = ["scripts/testing/web-app-ui.e2e.test.ts"];

const SECONDS: Record<string, number> = {
  "apps/server/designs/export/pages.e2e.test.ts": 31,
  "scripts/testing/advanced-mode-ui.e2e.test.ts": 147,
  "scripts/testing/chat-gallery.e2e.test.ts": 278,
  "scripts/testing/column-glide.e2e.test.ts": 30,
  "scripts/testing/control-tako-ui.e2e.test.ts": 76,
  "scripts/testing/dead-clicks.e2e.test.ts": 600,
  "scripts/testing/design-canvas.e2e.test.ts": 97,
  "scripts/testing/design-export.e2e.test.ts": 41,
  "scripts/testing/design-live-card.e2e.test.ts": 92,
  "scripts/testing/design-picks.e2e.test.ts": 58,
  "scripts/testing/designs-tab.e2e.test.ts": 75,
  "scripts/testing/right-side.e2e.test.ts": 138,
  "scripts/testing/storage-ui.e2e.test.ts": 81,
  "scripts/testing/surface-gallery.e2e.test.ts": 192,
  "scripts/testing/usage-details-ui.e2e.test.ts": 93,
};

export function browserSuites(): string[] {
  const found = execFileSync("git", ["grep", "-l", "TAKO_UI_E2E", "--", "*.e2e.test.ts"], { cwd: ROOT, encoding: "utf8" }).trim().split("\n");
  return found.filter((file) => !WAITING_FOR_AN_APP_FIX.includes(file) && !NEEDS_THE_BUILT_APP.includes(file));
}

if (import.meta.main) {
  const [part, parts] = process.argv[2]!.split("/").map(Number) as [number, number];
  const files = browserSuites();
  const { shardOf } = planShards(files, SECONDS, parts);
  console.log(files.filter((_, index) => shardOf[index] === part - 1).join("\n"));
}
