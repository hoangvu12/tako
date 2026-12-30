import { expect, it } from "vite-plus/test";

import { programScreen, type CallComputer } from "./program.ts";

const BOUNDS = { x: 0, y: 0, width: 400, height: 300 };

function budgetProgram() {
  const amounts = [{ row: "Food", value: "120" }, { row: "Rent", value: "900" }];
  const answers: Record<string, (args: Record<string, unknown>) => unknown> = {
    "list-windows": () => [{ id: "w1", title: "Budget", pid: 7, is_focused: true, bounds: BOUNDS }],
    snapshot: () => ({ tree: { role: "window", name: "Budget", children: amounts.map(({ row, value }, at) => ({
      role: "row", children: [{ role: "statictext", name: row }, { role: "textfield", name: "Amount", ref_id: `@s:e${at}`, value }],
    })) } }),
    "set-value": ({ ref_id, value }) => { amounts[Number(String(ref_id).at(-1))]!.value = String(value); return {}; },
  };
  const call: CallComputer = async (_tool, args) => ({ content: [{ type: "text", text: JSON.stringify({ data: answers[String(args.command)]!(args) }) }] });
  return { amounts, call };
}

it.each([["Food", ["50", "900"]], ["Rent", ["120", "50"]]])("reads back the field it typed into when another one has the same name (%s)", async (near, after) => {
  const { amounts, call } = budgetProgram(), screen = programScreen(call, "Budget");
  const { found } = await screen.find({ name: "Amount", near }, 0, null);
  if (found.is !== "thing") throw new Error(`found: ${found.is}`);
  expect(await screen.type(found.thing, "50", { answer: {}, isReal: false })).toEqual({ isKnown: true, now: "50" });
  expect(amounts.map(({ value }) => value)).toEqual(after);
});
