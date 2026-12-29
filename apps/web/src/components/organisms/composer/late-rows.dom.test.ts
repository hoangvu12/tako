// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vite-plus/test";

import { useLateRowsOnTop } from "./late-rows";
import type { SuggestionRow } from "./SuggestionList";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const row = (id: string, more: Partial<SuggestionRow> = {}): SuggestionRow => ({ id, name: id, icon: () => null, ...more });
const RETRY = row("retry", { isRetry: true });

function listOnThePage() {
  const root = createRoot(document.createElement("div"));
  let shown: string[] = [];
  function List({ typed, rows }: { typed: string | null; rows: SuggestionRow[] }) {
    shown = useLateRowsOnTop(typed, rows).map((one) => one.isLate ? `late ${one.id}` : one.id);
    return null;
  }
  return {
    show: async (typed: string | null, bots: string[], files: SuggestionRow[]) => {
      await act(async () => root.render(createElement(List, { typed, rows: [...bots.map((id) => row(id)), ...files] })));
      return shown;
    },
    leave: () => act(async () => root.unmount()),
  };
}

it("puts files that come late above the rows that are there, and below them again at the next letter", async () => {
  const list = listOnThePage();
  expect(await list.show("@", ["Juniper", "Quill"], [])).toEqual(["Juniper", "Quill"]);
  expect(await list.show("@", ["Juniper", "Quill"], [row("plan"), row("quinces")])).toEqual(["late plan", "late quinces", "Juniper", "Quill"]);
  expect(await list.show("@q", ["Quill"], [row("quinces")])).toEqual(["Quill", "quinces"]);
  await list.leave();
});

it("keeps every row in its place when a later answer no longer holds a file that is shown", async () => {
  const list = listOnThePage();
  await list.show("@p", ["Poppy"], [row("plan")]);
  expect(await list.show("@p", ["Poppy"], [row("prices")])).toEqual(["late prices", "Poppy", "plan"]);
  expect(await list.show("@p", ["Poppy"], [row("plants")])).toEqual(["late plants", "late prices", "Poppy", "plan"]);
  await list.leave();
});

it("opens with the files when nothing else was there to move", async () => {
  const list = listOnThePage();
  expect(await list.show("@seeds", [], [])).toEqual([]);
  expect(await list.show("@seeds", [], [row("seeds")])).toEqual(["seeds"]);
  await list.leave();
});

it("offers to try again on top when the files fail late, and no longer once they are asked for", async () => {
  const list = listOnThePage();
  await list.show("@", ["Quill"], []);
  expect(await list.show("@", ["Quill"], [RETRY])).toEqual(["late retry", "Quill"]);
  expect(await list.show("@q", ["Quill"], [RETRY])).toEqual(["Quill", "retry"]);
  expect(await list.show("@q", ["Quill"], [row("quinces")])).toEqual(["late quinces", "Quill"]);
  await list.leave();
});

it("puts what came late next to the rows that are there, and the row that opens more of it above", async () => {
  const list = listOnThePage();
  await list.show("/", ["goal"], []);
  expect(await list.show("/", ["goal"], [row("seeds"), row("soil"), row("more", { opensMore: true })])).toEqual(["late more", "late seeds", "late soil", "goal"]);
  await list.leave();
});
