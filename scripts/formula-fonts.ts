import type { Plugin } from "vite-plus";

/** KaTeX's stylesheet names every font as woff2, woff and ttf, and a build would ship all three. */
export const formulaFonts: Plugin = {
  name: "formula-fonts",
  enforce: "pre",
  transform: (css, id) => (id.endsWith("/katex/dist/katex.min.css") ? css.replaceAll(/,url\([^)]+\.(?:woff|ttf)\) format\("\w+"\)/g, "") : null),
};
