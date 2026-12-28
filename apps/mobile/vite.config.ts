import { existsSync, readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, normalizePath, type Plugin } from "vite-plus";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { licenseFiles } from "../../scripts/license-files.ts";
import { formulaFonts } from "../../scripts/formula-fonts.ts";
import { manualChunks, treeshake } from "../../scripts/manual-chunks.ts";
import { localesWithoutKeys } from "../../scripts/locales-without-keys.ts";

const root = fileURLToPath(new URL(".", import.meta.url));
const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
// a git worktree links node_modules to the main checkout: the fonts and packages served from there are allowed too
const modules = fileURLToPath(new URL("../../node_modules", import.meta.url));
const allow = existsSync(modules) ? [repoRoot, realpathSync(modules)] : [repoRoot];
const { version } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string };
const target = `http://127.0.0.1:${process.env.TAKO_PORT || 8799}`;

const drawingRenderer = fileURLToPath(new URL("../web/src/components/organisms/designs/renderer.ts", import.meta.url));
const pictureOnlyRenderer = fileURLToPath(new URL("./src/picture-only-renderer.ts", import.meta.url));
const designsAsPictures: Plugin = {
  name: "designs-as-pictures",
  enforce: "pre",
  load: (id) => (normalizePath(id) === normalizePath(drawingRenderer) ? `export * from ${JSON.stringify(normalizePath(pictureOnlyRenderer))};` : null),
};

export default defineConfig({
  root,
  plugins: [react(), tailwindcss(), formulaFonts, licenseFiles(repoRoot), localesWithoutKeys(), designsAsPictures],
  worker: { format: "es" },
  resolve: { alias: { "@": fileURLToPath(new URL("../web/src", import.meta.url)) } },
  define: { __APP_VERSION__: JSON.stringify(version) },
  server: {
    host: "127.0.0.1",
    port: Number(process.env.TAKO_MOBILE_PORT) || 5320,
    strictPort: true,
    fs: { allow },
    proxy: {
      "/api": { ws: true, target },
      "/.well-known/tako/environment": { target },
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      // phone.html is the development preview frame: the dev server serves it, a build never carries it
      input: { index: fileURLToPath(new URL("./index.html", import.meta.url)) },
      treeshake,
      output: { manualChunks },
    },
  },
});
