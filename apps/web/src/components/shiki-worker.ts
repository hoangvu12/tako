// Off-thread Shiki syntax highlighter worker so large code fences do not block the UI thread.
import type { HighlighterCore } from "shiki/core";
import { GROK_LIGHT_THEME } from "./code-theme-grok";

const LIGHT_THEME = GROK_LIGHT_THEME.name!;
const DARK_THEME = "github-dark-default";

// Shiki's package entry registers every grammar and theme (hundreds of chunks), so each one is imported on its own.
const grammarLoaders = {
  javascript: () => import("shiki/langs/javascript.mjs"),
  jsx: () => import("shiki/langs/jsx.mjs"),
  typescript: () => import("shiki/langs/typescript.mjs"),
  tsx: () => import("shiki/langs/tsx.mjs"),
  json: () => import("shiki/langs/json.mjs"),
  jsonc: () => import("shiki/langs/jsonc.mjs"),
  json5: () => import("shiki/langs/json5.mjs"),
  bash: () => import("shiki/langs/bash.mjs"),
  powershell: () => import("shiki/langs/powershell.mjs"),
  fish: () => import("shiki/langs/fish.mjs"),
  python: () => import("shiki/langs/python.mjs"),
  html: () => import("shiki/langs/html.mjs"),
  css: () => import("shiki/langs/css.mjs"),
  scss: () => import("shiki/langs/scss.mjs"),
  sass: () => import("shiki/langs/sass.mjs"),
  less: () => import("shiki/langs/less.mjs"),
  markdown: () => import("shiki/langs/markdown.mjs"),
  mdx: () => import("shiki/langs/mdx.mjs"),
  yaml: () => import("shiki/langs/yaml.mjs"),
  toml: () => import("shiki/langs/toml.mjs"),
  xml: () => import("shiki/langs/xml.mjs"),
  c: () => import("shiki/langs/c.mjs"),
  cpp: () => import("shiki/langs/cpp.mjs"),
  csharp: () => import("shiki/langs/csharp.mjs"),
  rust: () => import("shiki/langs/rust.mjs"),
  go: () => import("shiki/langs/go.mjs"),
  ruby: () => import("shiki/langs/ruby.mjs"),
  php: () => import("shiki/langs/php.mjs"),
  java: () => import("shiki/langs/java.mjs"),
  kotlin: () => import("shiki/langs/kotlin.mjs"),
  swift: () => import("shiki/langs/swift.mjs"),
  dart: () => import("shiki/langs/dart.mjs"),
  r: () => import("shiki/langs/r.mjs"),
  lua: () => import("shiki/langs/lua.mjs"),
  sql: () => import("shiki/langs/sql.mjs"),
  graphql: () => import("shiki/langs/graphql.mjs"),
  proto: () => import("shiki/langs/proto.mjs"),
  dockerfile: () => import("shiki/langs/dockerfile.mjs"),
  makefile: () => import("shiki/langs/makefile.mjs"),
  diff: () => import("shiki/langs/diff.mjs"),
  wasm: () => import("shiki/langs/wasm.mjs"),
};
export type GrammarFile = keyof typeof grammarLoaders;

let highlighterPromise: Promise<HighlighterCore> | undefined;
const grammarLoading = new Map<string, Promise<void>>();

function getHighlighter(): Promise<HighlighterCore> {
  if (highlighterPromise) return highlighterPromise;
  const created = (async () => {
    const { createHighlighterCore } = await import("shiki/core");
    const { createJavaScriptRegexEngine } = await import("shiki/engine/javascript");
    return createHighlighterCore({
      themes: [
        GROK_LIGHT_THEME,
        import("shiki/themes/github-dark-default.mjs").then((mod) => mod.default),
      ],
      langs: [],
      engine: createJavaScriptRegexEngine(),
    });
  })().catch((error: unknown) => {
    highlighterPromise = undefined;
    throw error;
  });
  highlighterPromise = created;
  return created;
}

function loadGrammar(highlighter: HighlighterCore, file: GrammarFile): Promise<void> {
  const pending = grammarLoading.get(file);
  if (pending) return pending;
  const next = grammarLoaders[file]()
    .then((mod) => highlighter.loadLanguage(mod.default))
    .catch((error: unknown) => {
      grammarLoading.delete(file);
      throw error;
    });
  grammarLoading.set(file, next);
  return next;
}

export type ShikiWorkerRequest = { id: number; code: string; grammar: GrammarFile | "text" };
export type ShikiWorkerReply = { id: number; ok: true; html: string } | { id: number; ok: false; error: string };

self.addEventListener("message", (event: MessageEvent<ShikiWorkerRequest>) => {
  const { id, code, grammar } = event.data;
  void (async () => {
    try {
      const highlighter = await getHighlighter();
      if (grammar !== "text") await loadGrammar(highlighter, grammar);
      const html = highlighter.codeToHtml(code, {
        lang: grammar,
        themes: { light: LIGHT_THEME, dark: DARK_THEME },
        defaultColor: "light-dark()",
      });
      self.postMessage({ id, ok: true, html } satisfies ShikiWorkerReply);
    } catch {
      self.postMessage({
        id,
        ok: false,
        error: "shiki worker highlight failed",
      } satisfies ShikiWorkerReply);
    }
  })();
});
