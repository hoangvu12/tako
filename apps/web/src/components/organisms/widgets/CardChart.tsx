import { useEffect, useMemo, useRef, useState } from "react";
import type { Result } from "vega-embed";
import { useAppFont, useColorScheme } from "@/lib/color-scheme";
import { t } from "@/lib/i18n";
import { vegaConfig } from "../../../../../../packages/shared/vega-config";
import { CARD_CHART_WIDTH, cardChartHeight, cardChartSpec, type CardChart as Chart } from "../../../../../../packages/shared/card-chart";
import { friendlyError } from "@/lib/plain-error";
import { Problem } from "@/components/molecules/Problem";
import { loadWhenServed } from "@/lib/stale-chunks";

export function ChartFailed({ reason }: { reason: string }) {
  return <Problem at="inline" className="mt-1">{t("data.chart.failed", { reason })}</Problem>;
}

export function CardChart({ chart }: { chart: Chart }) {
  const theme = useColorScheme(), font = useAppFont();
  const host = useRef<HTMLDivElement>(null);
  const drawn = useRef<Result | null>(null);
  const [width, setWidth] = useState(CARD_CHART_WIDTH);
  const [failed, setFailed] = useState<string | null>(null);
  const specText = useMemo(() => JSON.stringify(cardChartSpec(chart)), [chart]);
  const height = cardChartHeight(chart);
  const size = useRef({ width, height });
  size.current = { width, height };

  useEffect(() => {
    const element = host.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (element.clientWidth > 0) setWidth(element.clientWidth);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [specText]);

  useEffect(() => {
    const element = host.current;
    const spec = JSON.parse(specText) as Record<string, unknown> | null;
    if (!element || !spec) return;
    let alive = true;
    setFailed(null);
    void (async () => {
      const { default: embed } = await loadWhenServed(() => import("vega-embed"));
      if (!alive) return;
      const target = document.createElement("div");
      element.replaceChildren(target);
      const result = await embed(target, { ...spec, ...size.current } as Parameters<typeof embed>[1], { actions: false, ast: true, config: vegaConfig(theme, getComputedStyle(element).fontFamily) });
      if (!alive) { result.finalize(); return; }
      drawn.current = result;
    })().catch((cause) => {
      if (alive) setFailed(friendlyError(cause));
    });
    return () => {
      alive = false;
      drawn.current?.finalize();
      drawn.current = null;
      element.replaceChildren();
    };
  }, [specText, theme, font]);

  useEffect(() => {
    void drawn.current?.view.width(width).height(height).resize().runAsync().catch(() => undefined);
  }, [width, height]);

  if (specText === "null") return null;
  const series = chart.series.map((item) => item.label ?? item.field);
  return (
    <div className="min-w-0">
      <div
        ref={host}
        role="img"
        aria-label={t("widget.chart.label", { series: series.join(", "), count: chart.rows.length })}
        style={{ height }}
      />
      {failed && <ChartFailed reason={failed} />}
    </div>
  );
}
