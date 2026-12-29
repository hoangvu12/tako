import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";

import type { CardChart as Chart } from "../../../../../../packages/shared/card-chart";
import { CardChart } from "./CardChart";

describe("a card's chart", () => {
  it("has a name a screen reader can read, and draws nothing with no rows or no series", () => {
    const drawn = (chart: Chart) => renderToStaticMarkup(createElement(CardChart, { chart }));
    const week: Chart = { type: "bar", xField: "day", rows: [{ day: "Mon", a: 1, b: 2 }, { day: "Tue", a: 3, b: 4 }], series: [{ field: "a", label: "Opus" }, { field: "b", label: "Sonnet" }] };
    expect(drawn(week)).toContain('aria-label="Chart of Opus, Sonnet across 2 points"');
    expect(drawn({ ...week, rows: [] })).toBe("");
    expect(drawn({ ...week, series: [] })).toBe("");
  });
});
