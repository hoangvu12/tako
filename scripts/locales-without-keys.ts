import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { normalizePath, type Plugin } from "vite-plus";

const LOCALES = normalizePath(fileURLToPath(new URL("../apps/web/src/locales/", import.meta.url)));
const ENGLISH = `${LOCALES}en.json`;

const readPack = (file: string) => JSON.parse(readFileSync(file, "utf8")) as Record<string, string>;

function textsInEnglishKeyOrder(file: string): Array<string | undefined> {
  const pack = readPack(file);
  return Object.keys(readPack(ENGLISH)).map((key) => pack[key]);
}

export function localesWithoutKeys(): Plugin {
  return {
    name: "locales-without-keys",
    apply: "build",
    enforce: "pre",
    load(id) {
      const file = normalizePath(id);
      if (!file.startsWith(LOCALES) || !file.endsWith(".json") || file === ENGLISH) return null;
      return {
        code: `import en from ${JSON.stringify(ENGLISH)};
const texts = JSON.parse(${JSON.stringify(JSON.stringify(textsInEnglishKeyOrder(file)))});
export default Object.fromEntries(Object.keys(en).map((key, index) => [key, texts[index]]).filter(([, text]) => text));`,
        moduleType: "js",
      };
    },
  };
}
