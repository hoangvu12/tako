import type { Design, DesignNode } from "../../../../../../../packages/shared/design/design";
import { designOf, type SampleNode } from "../../../../../../../packages/shared/design-drawing/testing/samples";

const SCREEN = { width: 300, height: 100, padding: 20, gap: 8, alignItems: "flex-start", background: "#f7f5f0" } as const;
const WORDS = { fontSize: 14, color: "#ffffff" };
const RED = "#e4572e";

const writtenOut = (ink: string): Design => {
  const chip = (text: string, background: string): SampleNode => ({ padding: "8px 14px", borderRadius: 12, background, children: [{ text, ...WORDS }] });
  return designOf({ ...SCREEN, children: [chip("New", ink), chip("Sold", RED)] });
};

const placed = (ink: string): Design => {
  const nodes: DesignNode[] = [
    { id: "a1", type: "frame", name: "Chip", padding: "var(--pad)", borderRadius: 12, background: "var(--ink)", children: ["a2"] },
    { id: "a2", type: "text", name: "Label", text: "New", ...WORDS },
    { id: "a3", type: "frame", ...SCREEN, children: ["a4", "a5"] },
    { id: "a4", type: "part", part: "a1" },
    { id: "a5", type: "part", part: "a1", background: RED, changes: { a2: { text: "Sold" } } },
  ];
  return { ...designOf(), screens: ["a3"], parts: ["a1"], variables: { "--ink": ink, "--pad": "8px 14px" }, nodes: Object.fromEntries(nodes.map((node) => [node.id, node])) };
};

export const SHARED_PART_SAMPLES = { chips: placed("#29335c"), chipsWrittenOut: writtenOut("#29335c"), greenChips: placed("#15803d"), greenChipsWrittenOut: writtenOut("#15803d") };
