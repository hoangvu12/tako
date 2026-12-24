import { defineConfig, mergeConfig } from "vite-plus";
import web from "./apps/web/vite.config.ts";

export default mergeConfig(web, defineConfig({
  check: { fmt: false },
  lint: {
    ignorePatterns: [
      ".agent/**", ".agents/**", ".claude/**", ".codex/**", ".continue/**", ".cursor/**", ".gemini/**", ".opencode/**",
      ".pi/**", ".roo/**", ".windsurf/**", "dist/**", "dist-electron/**", "dist-native/**", "dist-server/**",
      "apps/desktop/vendor/**", "release/**", "third_party/**", "apps/desktop/resources/**",
    ],
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    overrides: [
      { files: ["**/*.{js,mjs,cjs}"], env: { node: true, browser: true, es2024: true }, rules: { "no-undef": "error" } },
      { files: ["apps/server/browser/open-browser/extension/*.js"], globals: { chrome: "readonly" } },
    ],
  },
}));
