import { None, logger, parse, View } from "vega";
import { compile, type Config, type TopLevelSpec } from "vega-lite";
import { describe, expect, it } from "vite-plus/test";

import { VEGA_CATEGORY_RANGE, vegaConfig } from "./vega-config.ts";
import { cardChartHeight, cardChartSpec, type CardChart } from "./card-chart.ts";

const data = [
  { day: "Mon", a: 4, b: 1 }, { day: "Tue", a: 6, b: 2 }, { day: "Wed", a: 9, b: 3 }, { day: "Thu", a: 5, b: 0 }, { day: "Fri", a: 2, b: 4 },
];

const chart = (given: Partial<CardChart>): CardChart => ({ type: "bar", rows: data, xField: "day", series: [], ...given });
const two = (type: CardChart["type"], stacked = false) => chart({ type, stacked, series: [{ field: "a", label: "Alpha" }, { field: "b", label: "Beta" }] });

interface Drawn {
  svg: string;
  /** Every bar, placed on the chart: its tip and its edges. */
  bars: Array<{ tip: string; x: number; top: number; bottom: number }>;
}

type Scene = { marktype?: string; role?: string; items?: Array<Record<string, unknown> & { items?: Scene[] }> };

async function draw(given: CardChart, width = 400): Promise<Drawn> {
  const spec = { ...cardChartSpec(given)!, width };
  const silent = logger(None);
  const { spec: runtime } = compile(spec as unknown as TopLevelSpec, { config: vegaConfig("dark", "sans-serif") as Config, logger: silent });
  const view = new View(parse(runtime), { renderer: "none" }).logger(silent);
  try {
    const svg = await view.toSVG();
    const bars: Drawn["bars"] = [];
    const visit = (mark: Scene, dx: number, dy: number) => {
      for (const item of mark.items ?? []) {
        const [x, y] = [dx + Number(item.x ?? 0), dy + Number(item.y ?? 0)];
        if (mark.marktype === "rect" && mark.role === "mark") bars.push({ tip: String((item.datum as { tip: string }).tip), x, top: y, bottom: y + Number(item.height) });
        if (mark.marktype === "group") for (const child of item.items ?? []) visit(child, x, y);
      }
    };
    visit((view.scenegraph() as unknown as { root: Scene }).root, 0, 0);
    return { svg, bars };
  } finally {
    view.finalize();
  }
}

const count = (markup: string, piece: string) => markup.split(piece).length - 1;
const marks = (markup: string, role: string) => count(markup, `aria-roledescription="${role}"`);

describe("a card's chart", () => {
  it.each([["bar", 10, 0, 0], ["line", 0, 2, 10], ["area", 0, 2, 10]] as const)("draws one mark per value of every series for %s", async (type, bars, lines, points) => {
    const { svg } = await draw(two(type));
    expect(marks(svg, "bar")).toBe(bars);
    expect(marks(svg, "line mark")).toBe(lines);
    expect(marks(svg, "point")).toBe(points);
    expect(marks(svg, "area mark")).toBe(type === "area" ? 2 : 0);
    // a mark is called by its tip
    expect(svg).toContain('aria-label="Wed · Alpha: 9"');
  });

  it("draws a column that stands far to the right in a wide table", async () => {
    const wide = [1, 2].map((day) => ({ day: `Day ${day}`, ...Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`c${i}`, i])), total: day * 10 }));
    const { bars } = await draw(chart({ rows: wide, series: [{ field: "total", label: "Total" }] }));
    expect(bars.map((bar) => bar.tip)).toEqual(["Day 1 · Total: 10", "Day 2 · Total: 20"]);
  });

  it("puts the bars of one row side by side, or stacked in one column with the first series at the foot", async () => {
    const mon = (drawn: Drawn) => ["Mon · Alpha: 4", "Mon · Beta: 1"].map((tip) => drawn.bars.find((bar) => bar.tip === tip)!);
    const [alpha, beta] = mon(await draw(two("bar")));
    expect(alpha!.x).toBeLessThan(beta!.x);
    expect(alpha!.bottom).toBeCloseTo(beta!.bottom);
    const [low, high] = mon(await draw(two("bar", true)));
    expect(low!.x).toBeCloseTo(high!.x);
    expect(high!.bottom).toBeCloseTo(low!.top);
  });

  it("leaves a gap in a line where a row has no value, instead of a mark at zero", async () => {
    const { svg } = await draw(chart({ type: "line", rows: [{ day: "Mon", a: 1 }, { day: "Tue", a: null }, { day: "Wed", a: 3 }, { day: "Thu", a: 2 }], series: [{ field: "a" }] }));
    expect(marks(svg, "point")).toBe(3);
    const path = /aria-roledescription="line mark" d="([^"]+)"/.exec(svg)![1]!;
    expect(count(path, "M")).toBe(2);
  });

  it("labels the x axis by row, and names two series but never one that only repeats its field", async () => {
    const both = (await draw(two("bar"))).svg;
    for (const row of data) expect(both).toContain(`>${row.day}</text>`);
    expect(both).toContain(">Beta</text>");
    expect((await draw(chart({ series: [{ field: "a" }] }))).svg).not.toContain('aria-roledescription="legend"');
  });

  it("keeps two rows named alike as two bands, and two series labelled alike in their own colours", async () => {
    const alike = chart({ rows: [{ day: "Mon", a: 1, b: 2 }, { day: "Mon", a: 3, b: 4 }], series: [{ field: "a", label: "Same" }, { field: "b", label: "Same" }] });
    const { svg, bars } = await draw(alike);
    expect(new Set(bars.map((bar) => bar.x)).size).toBe(4);
    expect(svg).toContain(`fill="${VEGA_CATEGORY_RANGE[0]}"`);
    expect(svg).toContain(`fill="${VEGA_CATEGORY_RANGE[1]}"`);
  });

  it("leaves room for the names of its series, and draws nothing with no rows or no series", () => {
    expect(cardChartHeight(two("bar"))).toBeGreaterThan(cardChartHeight(chart({ series: [{ field: "a" }] })));
    expect(cardChartSpec(chart({ rows: [], series: [{ field: "a" }] }))).toBeNull();
    expect(cardChartSpec(chart({}))).toBeNull();
  });
});
