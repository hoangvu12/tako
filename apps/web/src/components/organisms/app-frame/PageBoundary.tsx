import { Component, type ReactNode } from "react";

import { Button } from "@/components/atoms/Button";
import { t } from "@/lib/i18n";
import { isStaleChunkError, reloadForStaleChunks } from "@/lib/stale-chunks";
import { TAKO_VIEWBOX } from "@/tako/draw";
import { stillTakoMarkup } from "@/tako/engine";

const brokenTako = stillTakoMarkup("sad", { ink: "#f75e51" }, "tako-broken");

export class PageBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: unknown) {
    console.error(error);
    if (isStaleChunkError(error)) { try { reloadForStaleChunks(); } catch {} }
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="flex min-h-[100dvh] items-center justify-center p-6 text-center">
        <div className="flex max-w-md flex-col items-center">
          <svg viewBox={TAKO_VIEWBOX} width={96} height={96} aria-hidden="true" overflow="visible" dangerouslySetInnerHTML={{ __html: brokenTako }} />
          <h1 className="mt-5 text-lg font-semibold tracking-[-0.01em] text-ink">{t("page.broken.title")}</h1>
          <p className="mt-1.5 text-sm font-medium text-ink-secondary">{isStaleChunkError(this.state.error) ? t("error.plain.updated") : t("page.broken.body")}</p>
          <Button look="primary" size="page" className="mt-5" onClick={() => location.reload()}>
            {t("page.broken.reload")}
          </Button>
        </div>
      </div>
    );
  }
}
