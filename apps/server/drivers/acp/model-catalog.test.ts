import { expect, it } from "vite-plus/test";

import type { ModelCatalog } from "../../contracts.ts";
import { openStartupModelCatalog } from "../../startup-model-catalog.ts";
import { acpModelCatalog } from "./model-catalog.ts";

it("reads the list again at the next start after a sign-out during the start-up read", async () => {
  const fixed: ModelCatalog = { default: "built-in", options: [{ id: "built-in", label: "Built in" }] };
  let answer!: (catalog: ModelCatalog) => void;
  const open = () => acpModelCatalog({ instanceId: "signed-out-early", fixed, startFromSaved: true, resolve: () => new Promise((resolve) => { answer = resolve; }) });
  const catalog = open();
  const opened = openStartupModelCatalog({
    instanceId: "signed-out-early",
    use: (saved) => { catalog.models = saved; },
    current: () => catalog.models,
    refresh: () => catalog.refresh(),
  });
  await new Promise((resolve) => setImmediate(resolve));
  catalog.reset();
  answer({ default: "old-account", options: [{ id: "old-account", label: "Old account" }] });
  await ("pending" in opened ? opened.pending : opened);
  expect(catalog.models).toEqual(fixed);
  expect(open().unconfirmed).toBe(true);
});
