import { defineConfig, mergeConfig } from "vite-plus";
import web from "./apps/web/vite.config.ts";
import { PARTS, REACHES_UP, UI_SDK_IMPORTS, UPWARD_IMPORTS } from "./scripts/design-system/rule.ts";
import { DATA_LAYER, LAYER_INSIDES, NOT_MOVED, RAW_GLOBALS, RAW_IMPORTS, RAW_PROPERTIES, REVIEWED } from "./scripts/server-data/rule.ts";

const PAGE_CODE = ["apps/web/src/**", "apps/mobile/src/**"];
const PAGE_TESTS = ["**/*.test.{ts,tsx}"];
const SAVE = "Keep it through savedHere() or savedInWindow() in apps/web/src/lib/saved.ts, under a name listed in saved-names.ts.";
const SAVE_IN_DATABASE = "Open it through savedDatabases() in apps/web/src/lib/saved-databases.ts, under a name listed in saved-names.ts.";
const ASK_THE_PHONE = "Only apps/mobile/src/native-platform.ts talks to the phone: add a function to MobilePlatform (apps/web/src/mobile/platform.ts) and call that.";
const CLOSED_TO_THE_PAGE = { localStorage: SAVE, sessionStorage: SAVE, cookie: SAVE, cookieStore: SAVE, indexedDB: SAVE_IN_DATABASE, Capacitor: ASK_THE_PHONE };
const SAVES_ITSELF = ["apps/web/src/lib/saved.ts", "apps/web/src/lib/saved-databases.ts"];
const TALKS_TO_THE_PHONE = ["apps/mobile/src/native-platform.ts", "apps/mobile/src/splash.ts"];
const ASKS_THE_SERVER = [DATA_LAYER, "apps/web/src/**/testing/**", ...Object.values(REVIEWED).flat(), ...NOT_MOVED.reads];
const savedGlobals = Object.entries(CLOSED_TO_THE_PAGE).filter(([name]) => name !== "cookie").map(([name, message]) => ({ name, message }));
const savedProperties = Object.entries(CLOSED_TO_THE_PAGE).map(([property, message]) => ({ property, message }));
const phoneImports = { group: ["@capacitor/*", "@aparajita/*"], message: ASK_THE_PHONE };

export default mergeConfig(web, defineConfig({
  check: { fmt: false },
  lint: {
    ignorePatterns: [
      ".claude/**", "dist/**", "dist-electron/**", "dist-native/**", "dist-server/**", "apps/desktop/vendor/**", "release/**",
    ],
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    overrides: [
      { files: ["**/*.{js,mjs,cjs}"], env: { node: true, browser: true, es2024: true }, rules: { "no-undef": "error" } },
      { files: ["apps/server/browser/open-browser/extension/*.js"], globals: { chrome: "readonly" } },
      {
        files: PAGE_CODE,
        excludeFiles: [...PAGE_TESTS, ...SAVES_ITSELF],
        rules: {
          "no-restricted-globals": ["error", ...savedGlobals],
          "no-restricted-properties": ["error", ...savedProperties],
          "typescript/no-restricted-types": ["error", { types: { Storage: "Use SavedStorage from apps/web/src/lib/saved.ts, which takes listed names only." } }],
        },
      },
      {
        files: PAGE_CODE,
        excludeFiles: [...PAGE_TESTS, ...TALKS_TO_THE_PHONE],
        rules: { "no-restricted-imports": ["error", { patterns: [phoneImports, LAYER_INSIDES, UI_SDK_IMPORTS] }] },
      },
      {
        files: [DATA_LAYER],
        excludeFiles: PAGE_TESTS,
        rules: { "no-restricted-imports": ["error", { patterns: [phoneImports, UI_SDK_IMPORTS] }] },
      },
      {
        files: PAGE_CODE,
        excludeFiles: [...PAGE_TESTS, ...SAVES_ITSELF, ...TALKS_TO_THE_PHONE, ...ASKS_THE_SERVER],
        rules: {
          "no-restricted-globals": ["error", ...savedGlobals, ...RAW_GLOBALS],
          "no-restricted-properties": ["error", ...savedProperties, ...RAW_PROPERTIES],
          "no-restricted-imports": ["error", { patterns: [phoneImports, LAYER_INSIDES, UI_SDK_IMPORTS, ...RAW_IMPORTS] }],
        },
      },
      {
        files: [...REACHES_UP],
        rules: { "no-restricted-imports": ["error", { patterns: [phoneImports, LAYER_INSIDES, ...RAW_IMPORTS] }] },
      },
      {
        files: PARTS,
        excludeFiles: [...PAGE_TESTS, ...REACHES_UP],
        rules: { "no-restricted-imports": ["error", { patterns: [phoneImports, LAYER_INSIDES, UPWARD_IMPORTS, ...RAW_IMPORTS] }] },
      },
    ],
  },
}));
