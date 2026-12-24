import { GEIST_WOFF2, TAKOS } from "./standalone-page.generated.mjs";

const LIGHT = ":root{color-scheme:light;--app:#fdfdfd;--ink:#1c1c1c;--ink-2:#1c1c1cad;--inset:#e9e9e9}";
const DARK = ":root{color-scheme:dark;--app:#121212;--ink:#f5f5f5;--ink-2:#f5f5f5a8;--inset:#1b1b1b}";

function colors(dark) {
  if (dark === undefined) return `${LIGHT}@media (prefers-color-scheme:dark){${DARK}}`;
  return dark ? DARK : LIGHT;
}

export function standalonePage({ title, tako, content, dark }) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>
@font-face{font-family:Geist;src:url(data:font/woff2;base64,${GEIST_WOFF2}) format("woff2");font-weight:100 900}
${colors(dark)}
*{box-sizing:border-box}html,body{margin:0;min-height:100%}
body{font-family:Geist,-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;color:var(--ink);background:var(--app);-webkit-font-smoothing:antialiased}
main{min-height:100vh;display:grid;place-items:center;padding:24px}
.stack{width:100%;max-width:26rem;display:flex;flex-direction:column;align-items:center;text-align:center}
h1{margin:20px 0 0;font-size:18px;line-height:24px;font-weight:600;letter-spacing:-.01em}
p{margin:6px 0 0;font-size:14px;line-height:20px;font-weight:500;color:var(--ink-2);text-wrap:pretty}
a{color:var(--ink)}
.go{margin:20px 0 0;display:flex;gap:8px;justify-content:center}.go a{display:inline-flex;align-items:center;height:40px;padding:0 20px;border-radius:9999px;background:var(--ink);color:var(--app);font-size:14px;font-weight:600;text-decoration:none}
.go a+a{background:var(--inset);color:var(--ink)}
.hint{font-size:13px;line-height:18px;margin-top:20px}
code{display:block;margin-top:8px;padding:10px 12px;border-radius:10px;background:var(--inset);font:500 12px/18px ui-monospace,"SF Mono",Menlo,Consolas,monospace;color:var(--ink);overflow-wrap:anywhere;text-align:left}
</style></head><body><main><div class="stack">${TAKOS[tako]}${content}</div></main></body></html>`;
}
