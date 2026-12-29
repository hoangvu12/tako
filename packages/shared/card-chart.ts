export interface CardChart {
  type: "bar" | "line" | "area";
  rows: ReadonlyArray<Record<string, unknown>>;
  xField: string;
  series: ReadonlyArray<{ field: string; label?: string }>;
  stacked?: boolean;
}

export const CARD_CHART_WIDTH = 560;
const PLOT_HEIGHT = 160;
const LEGEND_BAND = 24;

const hasLegend = ({ series }: CardChart) => series.length > 1 || (series.length === 1 && series[0]!.label !== undefined && series[0]!.label !== series[0]!.field);

export const cardChartHeight = (chart: CardChart): number => PLOT_HEIGHT + (hasLegend(chart) ? LEGEND_BAND : 0);

export function cardChartSpec(chart: CardChart): Record<string, unknown> | null {
  const { type, rows, xField } = chart;
  const series = chart.series.slice(0, 4).map(({ field, label = field }) => ({ field, label }));
  if (!rows.length || !series.length) return null;
  const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 2 });
  const rowLabels = rows.map((row) => {
    const value = row[xField];
    return typeof value === "string" || typeof value === "number" ? String(value) : "";
  });
  const values = rows.flatMap((row, at) => series.map((item, index) => {
    const raw = row[item.field];
    const value = typeof raw === "number" && Number.isFinite(raw) ? raw : null;
    return { row: at, series: index, value, tip: value === null ? null : `${rowLabels[at]} · ${item.label}: ${compact.format(value)}` };
  }));
  const highest = Math.max(0, ...values.map((datum) => Math.abs(datum.value ?? 0)));
  const yAxis = { title: null, grid: true, tickCount: 4, ...(highest >= 10_000 ? { format: "~s", labelExpr: "replace(datum.label, 'G', 'B')" } : {}) };
  const y = (stack: "zero" | null) => ({ field: "value", type: "quantitative", stack, axis: yAxis });
  const point = rows.length > 40 ? false : { size: rows.length > 16 ? 8 : 24 };
  const line = { mark: { type: "line", point }, encoding: { y: y(null) } };
  const layer = type === "bar"
    ? [{
        transform: [{ filter: "datum.value !== null" }],
        mark: { type: "bar", ...(chart.stacked ? {} : { cornerRadiusEnd: 3 }) },
        encoding: {
          y: y("zero"),
          order: { field: "series", type: "quantitative" },
          ...(series.length > 1 && !chart.stacked ? { xOffset: { field: "series", type: "nominal", scale: { domain: series.map((_, index) => index), paddingInner: 0.08 } } } : {}),
        },
      }]
    : type === "area" ? [{ mark: { type: "area", opacity: 0.18, line: false }, encoding: { y: y(null) } }, line] : [line];
  const legend = hasLegend(chart)
    ? { title: null, orient: "bottom", direction: "horizontal", symbolOpacity: 1, labelExpr: "seriesLabels[datum.value]", ...(series.reduce((sum, item) => sum + item.label.length, 0) > 48 ? { columns: 2 } : {}) }
    : null;
  return {
    $schema: "https://vega.github.io/schema/vega-lite/v6.json",
    width: "container",
    height: cardChartHeight(chart),
    autosize: { type: "fit", contains: "padding" },
    padding: { top: 4, right: 0, bottom: 0, left: 0 },
    params: [{ name: "rowLabels", value: rowLabels }, { name: "seriesLabels", value: series.map((item) => item.label) }],
    data: { values },
    encoding: {
      x: {
        field: "row",
        type: "ordinal",
        scale: { domain: rows.map((_, at) => at) },
        axis: { title: null, labelAngle: 0, labelLimit: 90, labelOverlap: "greedy", labelExpr: "rowLabels[datum.value]" },
      },
      color: { field: "series", type: "nominal", scale: { domain: series.map((_, index) => index) }, legend },
      tooltip: { field: "tip", type: "nominal" },
      description: { field: "tip", type: "nominal" },
    },
    layer,
  };
}
