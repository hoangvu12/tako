import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { WrapText } from "@/icons";
import { lazyScreen } from "@/components/organisms/app-frame/lazy-screen";
import { useCopyFeedback } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import { rememberRenderedSize, renderedSize } from "@/lib/image-cache";
import { friendlyError } from "@/lib/plain-error";
import { CodePlate, codeHash } from "./CodeBlock";
import { Problem } from "@/components/molecules/Problem";
import { loadWhenServed } from "@/lib/stale-chunks";

const MermaidViewer = lazyScreen("MermaidViewer", async () => (await import("@/components/organisms/picture-viewer/MermaidViewer")).MermaidViewer);

const mermaidCache = new Map<string, string>();
const MERMAID_CACHE_MAX = 50;
let mermaidIdsUsedEvenByFailedRenders = 0;
const mermaidKey = (scheme: "dark" | "light", code: string) => `${scheme}:${codeHash(code)}`;

function mermaidScheme(element: HTMLElement | null): "dark" | "light" {
  return element && getComputedStyle(element).getPropertyValue("--code-color-scheme").trim() === "light" ? "light" : "dark";
}

const MERMAID_FONT = '"Inter", -apple-system, BlinkMacSystemFont, "SF UI Text", "Segoe UI", system-ui, sans-serif';
const skinListeners = new Set<() => void>();
let skinObserver: MutationObserver | null = null;

function subscribeSkinChange(listener: () => void): () => void {
  skinListeners.add(listener);
  if (!skinObserver) {
    skinObserver = new MutationObserver(() => {
      for (const notify of skinListeners) notify();
    });
    skinObserver.observe(document.documentElement, { subtree: true, attributeFilter: ["data-skin"] });
  }
  return () => {
    skinListeners.delete(listener);
    if (skinListeners.size === 0 && skinObserver) {
      skinObserver.disconnect();
      skinObserver = null;
    }
  };
}

/** Security: the only HTML injected is the SVG mermaid.render() returns under securityLevel "strict". */
export function MermaidDiagram({ code }: { code: string }) {
  const frame = useRef<HTMLDivElement | null>(null);
  const [skinEpoch, setSkinEpoch] = useState(0);
  const [svg, setSvg] = useState<string | null>(() =>
    mermaidCache.get(mermaidKey(mermaidScheme(typeof document === "undefined" ? null : document.documentElement), code)) ?? null);
  const strictMermaidMarkup = useMemo(() => (svg ? { __html: svg } : null), [svg]);
  const [error, setError] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const { state: copied, copy } = useCopyFeedback(code);
  const sizeKey = `mermaid:${codeHash(code)}`;
  const [reserved] = useState(() => renderedSize(sizeKey));
  const expand = svg && !error ? { label: t("mermaid.expandAria"), onClick: () => setExpanded(true) } : undefined;
  const viewer = expanded && svg && <MermaidViewer svg={svg} onClose={() => setExpanded(false)} />;

  useEffect(() => subscribeSkinChange(() => setSkinEpoch((epoch) => epoch + 1)), []);

  useEffect(() => {
    const scheme = mermaidScheme(frame.current);
    const key = mermaidKey(scheme, code);
    const cached = mermaidCache.get(key);
    if (cached) {
      setSvg(cached);
      setError(null);
      return;
    }
    let alive = true;
    loadWhenServed(() => import("mermaid"))
      .then((module) => {
        mermaidIdsUsedEvenByFailedRenders += 1;
        module.default.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          suppressErrorRendering: true,
          theme: scheme === "light" ? "default" : "dark",
          fontFamily: MERMAID_FONT,
        });
        return module.default.render(`tako-mermaid-${mermaidIdsUsedEvenByFailedRenders}`, code);
      })
      .then((out) => {
        if (!alive) return;
        if (mermaidCache.size >= MERMAID_CACHE_MAX) mermaidCache.delete(mermaidCache.keys().next().value!);
        mermaidCache.set(key, out.svg);
        setSvg(out.svg);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (!alive) return;
        const message = friendlyError(cause);
        setError(message.length > 300 ? `${message.slice(0, 300)}…` : message);
      });
    return () => {
      alive = false;
    };
  }, [code, skinEpoch]);

  useLayoutEffect(() => {
    const drawn = svg && frame.current?.querySelector("svg");
    if (!drawn) return;
    const box = drawn.viewBox?.baseVal;
    const width = Number.parseFloat(drawn.style.maxWidth) || box?.width || 0;
    const height = box && box.width > 0 ? width * (box.height / box.width) : 0;
    if (width > 0 && height > 0) rememberRenderedSize(sizeKey, { w: Math.round(width), h: Math.round(height) });
  }, [svg, sizeKey]);

  const waiting = !svg && !error && !showSource && reserved;
  const diagram = <>
    {error && <Problem at="inline" className="ps-3 pe-17 pt-2 touch:pe-21">{t("chat.markdown.diagramFailed")} {error}</Problem>}
    {strictMermaidMarkup && <div className="overflow-x-auto p-3 [&_svg]:!max-w-full" dangerouslySetInnerHTML={strictMermaidMarkup} />}
    {waiting && <div className="p-3"><div data-mermaid-reserved style={{ width: `min(100%, ${reserved.w}px)`, aspectRatio: `${reserved.w} / ${reserved.h}` }} /></div>}
    {(showSource || (!svg && !waiting) || error) && (
      <pre className="overflow-x-auto px-3 py-2 text-label leading-5 text-ink-secondary">{code}</pre>
    )}
  </>;
  return (
    <div ref={frame} dir="ltr" className="group/code relative my-2.5 overflow-hidden rounded-lg bg-ink/[0.04]">
      <CodePlate copied={copied} onCopy={copy} copyLabel={t("code.copySource")} expand={expand} items={[
        { key: "source", label: t(showSource ? "code.hideSource" : "code.showSource"), icon: <WrapText size={16} />, current: showSource, onSelect: () => setShowSource((shown) => !shown) },
        { key: "about", label: t("code.mermaid"), disabled: true, startsGroup: true },
      ]} />
      {diagram}
      {viewer}
    </div>
  );
}
