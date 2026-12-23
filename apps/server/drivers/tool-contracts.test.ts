import { expect, it } from "vite-plus/test";
import { CHECKLIST_TOOL_DEFINITION } from "./agents-checklist-tool.ts";
import { PURCHASE_TOOL_DEFINITIONS } from "./agents-purchase-tools.ts";

const described = (tools: readonly { name: string; description: string }[], name: string) => tools.find((tool) => tool.name === name)!.description;

it("asks for the person's tap before a purchase made any way, not only in a browser", () => {
  expect(described(PURCHASE_TOOL_DEFINITIONS, "confirm_purchase")).toContain("Required before any purchase's final step, in a browser, an app or an API");
});

it("starts bulk sends as the person only once their draft is approved", () => {
  expect(CHECKLIST_TOOL_DEFINITION.description).toContain("Sends as them begin only once their draft is approved.");
});

