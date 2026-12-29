import { readdirSync } from "node:fs";
import { expect, it } from "vite-plus/test";

import { ACTION_CATALOG } from "./action-catalog/index.ts";
import { actionsIn, isPartFile, NOT_CALLED } from "./testing/every-action.ts";

it("calls every Action a bot may call in exactly one of the files", () => {
  const called = readdirSync(import.meta.dirname).filter(isPartFile).flatMap(actionsIn).map(({ id }) => id);
  const callable = ACTION_CATALOG.filter(({ id, personOnly }) => !personOnly && !Object.hasOwn(NOT_CALLED, id)).map(({ id }) => id);
  expect(called.toSorted()).toEqual(callable.toSorted());
});
