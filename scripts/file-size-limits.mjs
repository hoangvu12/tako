const HARD_CAP = 2000;
const LISTED_FROM = 1000;

const MAX_LINES = {
  "apps/server/drivers/claude.ts": 2096,
  "apps/server/routines.ts": 1520,
  "apps/server/config.ts": 1185,
  "apps/server/routine-requests.ts": 1445,
  "apps/server/index.ts": 12330,
  "apps/desktop/main.mjs": 2452,
  "apps/web/src/state/store.tsx": 3023,
  "apps/server/drivers/codex.ts": 1804,
  "apps/server/vps-computer.ts": 1416,
  "scripts/mcp-server.ts": 1161,
  "apps/server/container-computer.ts": 1224,
  "apps/server/browser-runtime.ts": 1132,
  "apps/server/drivers/acp/core.ts": 1914,
  "apps/web/src/components/Composer.tsx": 1151,
  "apps/server/browser-live.ts": 1100,
  "apps/server/browser/viewers/core.ts": 1030,
  "apps/server/store.ts": 1935,
  "apps/web/src/components/Sidebar.tsx": 1089,
};

export const SOURCE_FOLDERS = ["apps/server", "packages/shared", "apps/web/src", "scripts", "evals", "apps/desktop", "apps/companion"];

export function isCounted(file) {
  return SOURCE_FOLDERS.some((folder) => file.startsWith(`${folder}/`)) && /\.(ts|tsx|mjs|cjs)$/.test(file)
    && !/\.test\.|\.node-test\.|\/testing\/|goldens|^apps\/desktop\/vendor\//.test(file);
}

export function sizeProblem(file, text) {
  const lines = text.split("\n").length - 1;
  const listed = MAX_LINES[file];
  if (listed !== undefined) return lines > listed ? `${file} grew to ${lines} lines (listed at ${listed}): move code out, do not add here` : null;
  if (lines > HARD_CAP) return `${file} is ${lines} lines, over the ${HARD_CAP}-line cap: split it`;
  if (lines > LISTED_FROM) return `${file} is ${lines} lines: a new file over ${LISTED_FROM} lines needs a line in scripts/file-size-limits.mjs and a reason`;
  return null;
}
