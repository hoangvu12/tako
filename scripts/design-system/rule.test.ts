import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, expect, it } from "vite-plus/test";

import repo from "../../vite.config.ts";
import { refusedFiles } from "../testing/refused-files.ts";
import { REACHES_UP, UPWARD_IMPORTS } from "./rule.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), "design-system-rule-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

function configFile(name: string, config: object) {
  const file = join(scratch, name);
  writeFileSync(file, JSON.stringify(config));
  return file;
}

it("a part that no longer reaches up leaves the list", () => {
  const reachesUp = configFile("reaches-up.json", { categories: { correctness: "off" }, rules: { "no-restricted-imports": ["error", { patterns: [UPWARD_IMPORTS] }] } });
  const reaching = refusedFiles(reachesUp, ROOT, ["apps/web/src/components/atoms", "apps/web/src/components/molecules"]);
  expect(REACHES_UP.filter((file) => !reaching.has(file))).toEqual([]);
});

it("UI SDK stays inside atoms and molecules, and those know no organism and no page state", () => {
  const files: Record<string, string> = {
    "refused/components/organisms/chat/New.ts": 'import { Dialog } from "@ui-sdk/react/dialog"; void Dialog;',
    "refused/mobile/New.ts": 'import type { Switch } from "@ui-sdk/react/switch"; export type Same = typeof Switch;',
    "refused/state/server-data/new.ts": 'export { Dialog } from "@ui-sdk/react/dialog";',
    "refused/components/atoms/Up.ts": 'import { Card } from "@/components/organisms/chat/Card"; void Card;',
    "refused/components/atoms/UpBesideIt.ts": 'import { Card } from "../organisms/chat/Card"; void Card;',
    "refused/components/molecules/State.ts": 'import { useStore } from "@/state/store"; void useStore;',
    "refused/components/molecules/StateType.ts": 'import type { Bot } from "../../state/store"; export type Same = Bot;',
    "allowed/components/atoms/New.ts": 'import { Switch } from "@ui-sdk/react/switch"; import { cn } from "@/lib/cn"; void [Switch, cn];',
    "allowed/components/molecules/New.ts": 'import { Button } from "@/components/atoms/Button"; void Button;',
    "allowed/components/organisms/chat/New.ts": 'import { Button } from "@/components/atoms/Button"; import { useStore } from "@/state/store"; void [Button, useStore];',
  };
  const refusedOf = (kind: string) => {
    const cwd = join(scratch, kind);
    for (const [name, text] of Object.entries(files).filter(([file]) => file.startsWith(`${kind}/`))) {
      const file = join(cwd, "apps/web/src", name.slice(kind.length + 1));
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
    }
    const config = configFile(`${kind}/repo.json`, { ...repo.lint, jsPlugins: [], rules: {} });
    return [...refusedFiles(config, cwd, ["apps"])].map((file) => file.replace("apps/web/src", kind)).sort();
  };
  expect(refusedOf("refused")).toEqual(Object.keys(files).filter((file) => file.startsWith("refused/")).sort());
  expect(refusedOf("allowed")).toEqual([]);
});
