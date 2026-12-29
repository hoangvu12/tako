import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { PAGE_TOKENS } from "../packages/shared/app-frame/theme.ts";
import { parseSkins, resolve } from "./skins-css.mjs";

const read = (path: string) => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), "utf8");
export const PAGE_THEME_FILE = "packages/shared/app-frame/page-theme.json";

function skins() {
  const parsed = [...(parseSkins(read("apps/web/src/styles/tokens.css")) as Map<string, Record<string, string>>)].filter(([id]) => !id.endsWith("(phone)"));
  return Object.fromEntries(parsed.map(([id, tokens]) => {
    const value = (token: string): string => resolve(tokens[token] ?? "", tokens).replace(/\s+/g, " ").trim();
    return [id, { scheme: value("--code-color-scheme"), tokens: Object.fromEntries(PAGE_TOKENS.map((token) => [token, value(token)])) }];
  }));
}

function fontFaces(name: string): string {
  const folder = `node_modules/@fontsource-variable/${name}`;
  const { version } = JSON.parse(read(`${folder}/package.json`)) as { version: string };
  return read(`${folder}/index.css`)
    .replace(/\/\*.*?\*\//gs, "")
    .replaceAll("url(./", `url(https://cdn.jsdelivr.net/npm/@fontsource-variable/${name}@${version}/`)
    .replace(/\s+/g, " ").replace(/ ?([{};:,]) ?/g, "$1").trim();
}

export const pageTheme = (): string => `${JSON.stringify({ fontFaces: fontFaces("geist") + fontFaces("geist-mono"), skins: skins() }, null, 1)}\n`;

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) writeFileSync(fileURLToPath(new URL(`../${PAGE_THEME_FILE}`, import.meta.url)), pageTheme());
