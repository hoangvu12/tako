// @vitest-environment happy-dom
import { act, createElement, useReducer, type Dispatch } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { editRuleNext } from "@/lib/permission-card";
import { BotEditorStore, initialState, reducer, type Action, type AppState } from "@/state/store";
import { typeInto } from "@/testing/type-into";
import type { PermissionRules } from "../../../../../../packages/shared/permission-rules";
import { PhoneRuleLists } from "@/mobile/sheets/PermissionRuleLists";
import { RuleLists } from "./PermissionRuleLists";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let saved: Array<Record<string, string>>;
beforeEach(() => {
  setLocale("en");
  saved = [];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, init) => {
    if (String(input) === "/api/permission-rules") saved.push({ method: String(init?.method), ...JSON.parse(String(init?.body)) as Record<string, string> });
    return Response.json({ ok: true, rules: { askFirst: [], neverAsk: [] } });
  }));
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => { act(() => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals(); });

const lists = [["desktop", RuleLists], ["phone", PhoneRuleLists]] as const;
const show = (Lists: (typeof lists)[number][1], rules: PermissionRules) => act(async () => root.render(createElement(BotEditorStore, {
  value: { state: { ...initialState, config: { ...initialState.config, permissions: { rules } } as typeof initialState.config }, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} },
  children: createElement(Lists),
})));
const list = (name: string) => document.querySelector(`[data-permission-rules="${name}"]`)!.closest("section")!;
const button = (within: Element, label: string) => [...within.querySelectorAll("button")].find((one) => one.textContent === label || one.getAttribute("aria-label")?.startsWith(label))!;
const press = (within: Element, label: string) => act(async () => { button(within, label).click(); });
const type = (within: Element, words: string) => act(async () => { typeInto(within.querySelector("input")!, words); });

it.each(lists)("starts with both lists empty, each with only Add rule (%s)", async (_, Lists) => {
  await show(Lists, { askFirst: [], neverAsk: [] });
  expect(list("askFirst").textContent).toMatch(/^(Rules)?Ask firstAdd rule$/u);
  expect(list("neverAsk").textContent).toBe("Never askAdd rule");
});

it.each(lists)("adds a rule typed in place to its own list (%s)", async (_, Lists) => {
  await show(Lists, { askFirst: ["Deleting things"], neverAsk: [] });
  await press(list("neverAsk"), "Add rule");
  await type(list("neverAsk"), "Replying to Sam");
  await press(list("neverAsk"), "Save rule");
  expect(saved).toEqual([{ method: "POST", list: "neverAsk", rule: "Replying to Sam" }]);
});

it.each(lists)("leaves another setting that changed during the save as it now is (%s)", async (_, Lists) => {
  let answer = () => {};
  vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => { answer = () => resolve(Response.json({ ok: true, rules: { askFirst: ["Paying"], neverAsk: [] } })); }));
  const configWith = (askFirst: string[], notifications: string) => ({ ...initialState.config, notifications, permissions: { rules: { askFirst, neverAsk: [] } } }) as unknown as NonNullable<AppState["config"]>;
  let shown = {} as AppState, change: Dispatch<Action> = () => {};
  function App() {
    const [state, dispatch] = useReducer(reducer, { ...initialState, config: configWith([], "before") });
    shown = state;
    change = dispatch;
    return createElement(BotEditorStore, { value: { state, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} }, children: createElement(Lists) });
  }
  await act(async () => root.render(createElement(App)));
  await press(list("askFirst"), "Add rule");
  await type(list("askFirst"), "Paying");
  await press(list("askFirst"), "Save rule");
  await act(async () => change({ type: "configStatus", config: configWith(["Paying"], "after") }));
  await act(async () => answer());
  expect(shown.config).toEqual(configWith(["Paying"], "after"));
  expect(list("askFirst").textContent).toContain("Paying");
});

it.each(lists)("saves nothing when the cross is pressed (%s)", async (_, Lists) => {
  await show(Lists, { askFirst: [], neverAsk: [] });
  await press(list("askFirst"), "Add rule");
  await type(list("askFirst"), "Paying");
  await press(list("askFirst"), "Cancel");
  expect(saved).toEqual([]);
  expect(list("askFirst").querySelector("input")).toBeNull();
});

it.each(lists)("keeps the field open with what was typed when saving fails, for a new and a changed rule (%s)", async (_, Lists) => {
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => { throw new TypeError("Failed to fetch"); }));
  await show(Lists, { askFirst: ["Paying"], neverAsk: [] });
  for (const [name, opener, words] of [["neverAsk", "Add rule", "Replying to Sam"], ["askFirst", "Edit rule", "Paying over 50"]] as const) {
    await press(list(name), opener);
    await type(list(name), words);
    await press(list(name), "Save rule");
    expect(list(name).querySelector("input")?.value).toBe(words);
  }
});

it.each(lists)("sends only the one rule it changes or removes, so a rule added on another device stays (%s)", async (_, Lists) => {
  await show(Lists, { askFirst: ["Deleting things", "Paying"], neverAsk: [] });
  await press(list("askFirst"), "Edit rule");
  await type(list("askFirst"), "Deleting files");
  await press(list("askFirst"), "Save rule");
  await press(list("askFirst"), "Remove rule");
  expect(saved).toEqual([{ method: "PATCH", list: "askFirst", from: "Deleting things", to: "Deleting files" }, { method: "PATCH", list: "askFirst", from: "Deleting things", to: "" }]);
});

it.each(lists)("takes no 21st rule and says why (%s)", async (_, Lists) => {
  await show(Lists, { askFirst: Array.from({ length: 20 }, (_, index) => `Rule ${index + 1}`), neverAsk: [] });
  expect(button(list("askFirst"), "Add rule").disabled).toBe(true);
  expect(list("askFirst").textContent).toContain("This list holds 20 rules. Remove one to add another.");
  expect(button(list("neverAsk"), "Add rule").disabled).toBe(false);
});

it.each(lists)("opens the rule a card asked to edit (%s)", async (_, Lists) => {
  editRuleNext("Replying to Sam");
  await show(Lists, { askFirst: [], neverAsk: ["Replying to Sam"] });
  expect(list("neverAsk").querySelector("input")?.value).toBe("Replying to Sam");
});

const SAID = "Yes, answer the airline about this refund yourself. ".repeat(8).trim();
const wish = (words: string) => `Answer the airline about this refund. Only as far as I said it: "${words}"`;

it.each(lists)("shows what was allowed first, and opens the person's own long message under it (%s)", async (_, Lists) => {
  await show(Lists, { askFirst: [], neverAsk: [wish(SAID)] });
  expect(list("neverAsk").textContent).toContain("Answer the airline about this refund");
  expect(list("neverAsk").textContent).not.toContain(SAID);
  await press(list("neverAsk"), "Only as far as I said it");
  expect(list("neverAsk").textContent).toContain(SAID);
  await press(list("neverAsk"), "Remove rule");
  expect(saved).toEqual([{ method: "PATCH", list: "neverAsk", from: wish(SAID), to: "" }]);
});

it.each(lists)("shows a short message at once (%s)", async (_, Lists) => {
  await show(Lists, { askFirst: [], neverAsk: [wish("Answer them yourself")] });
  expect(list("neverAsk").textContent).toContain('Only as far as I said it: "Answer them yourself"');
});
