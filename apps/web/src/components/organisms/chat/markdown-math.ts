import { useEffect, useState } from "react";
import type { Options as MarkdownOptions } from "react-markdown";
import { loadWhenServed } from "@/lib/stale-chunks";

type KatexPlugin = (typeof import("rehype-katex"))["default"];

let katexPlugin: KatexPlugin | null = null;
let katexLoad: Promise<void> | null = null;

export function ensureChatKatex(): Promise<void> {
  if (katexPlugin) return Promise.resolve();
  katexLoad ??= loadWhenServed(async () => {
    const mod = await import("rehype-katex");
    if (typeof document !== "undefined") await import("katex/dist/katex.min.css");
    katexPlugin = mod.default;
  }).catch(error => {
    katexLoad = null;
    throw error;
  });
  return katexLoad;
}

const NO_REHYPE_PLUGINS: NonNullable<MarkdownOptions["rehypePlugins"]> = [];
let katexPlugins: { plugin: KatexPlugin; list: NonNullable<MarkdownOptions["rehypePlugins"]> } | null = null;
export const rehypePluginsFor = (math: KatexPlugin | null) => {
  if (!math) return NO_REHYPE_PLUGINS;
  if (katexPlugins?.plugin !== math) katexPlugins = { plugin: math, list: [math] };
  return katexPlugins.list;
};

export function useMathPlugin(needsMath: boolean): KatexPlugin | null {
  const [katexReady, setKatexReady] = useState(() => katexPlugin !== null);
  useEffect(() => {
    if (!needsMath) return;
    if (katexPlugin) {
      setKatexReady(true);
      return;
    }
    let alive = true;
    void ensureChatKatex().then(() => {
      if (alive) setKatexReady(true);
    }, () => {
    });
    return () => {
      alive = false;
    };
  }, [needsMath]);
  return needsMath && katexReady ? katexPlugin : null;
}
