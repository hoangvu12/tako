import { defineConfig, mergeConfig } from "vite-plus";
import web from "./apps/web/vite.config.ts";

const PAGE_CODE = ["apps/web/src/**", "apps/mobile/src/**"];
const PAGE_TESTS = ["**/*.test.{ts,tsx}"];
const SAVE = "Keep it through savedHere() or savedInWindow() in apps/web/src/lib/saved.ts, under a name listed in saved-names.ts.";
const SAVE_IN_DATABASE = "Open it through savedDatabases() in apps/web/src/lib/saved-databases.ts, under a name listed in saved-names.ts.";
const ASK_THE_PHONE = "Only apps/mobile/src/native-platform.ts talks to the phone: add a function to MobilePlatform (apps/web/src/mobile/platform.ts) and call that.";
const CLOSED_TO_THE_PAGE = { localStorage: SAVE, sessionStorage: SAVE, cookie: SAVE, cookieStore: SAVE, indexedDB: SAVE_IN_DATABASE, Capacitor: ASK_THE_PHONE };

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
      {
        files: PAGE_CODE,
        excludeFiles: [...PAGE_TESTS, "apps/web/src/lib/saved.ts", "apps/web/src/lib/saved-databases.ts"],
        rules: {
          "no-restricted-globals": ["error", ...Object.entries(CLOSED_TO_THE_PAGE).filter(([name]) => name !== "cookie").map(([name, message]) => ({ name, message }))],
          "no-restricted-properties": ["error", ...Object.entries(CLOSED_TO_THE_PAGE).map(([property, message]) => ({ property, message }))],
          "typescript/no-restricted-types": ["error", { types: { Storage: "Use SavedStorage from apps/web/src/lib/saved.ts, which takes listed names only." } }],
        },
      },
      {
        files: PAGE_CODE,
        excludeFiles: [...PAGE_TESTS, "apps/mobile/src/native-platform.ts", "apps/mobile/src/splash.ts"],
        rules: { "no-restricted-imports": ["error", { patterns: [{ group: ["@capacitor/*", "@capacitor-mlkit/*", "@aparajita/*"], message: ASK_THE_PHONE }] }] },
      },
    ],
  },
}));
