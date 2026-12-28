import type { Scene } from "../../browser/page-things.ts";
import { lettersOf, siteWordOfHost } from "../../link-preview/meta.ts";
import { redactSecretsInText } from "../../redact.ts";
import { inOneLine } from "../words.ts";
import { hasBlank } from "./blanks.ts";

const LONGEST_NAME = 60, BETWEEN = /\s+[-–—|·:]\s+/u;

export function siteNameOf({ address, title, siteName }: Scene, out: (text: string) => string): string | undefined {
  const word = siteWordOfHost(URL.parse(address)?.hostname ?? ""), parts = title.split(BETWEEN);
  const name = inOneLine(siteName || parts.find((part) => word.length > 2 && lettersOf(part).includes(word)) || title);
  const isAboutThisTime = hasBlank(out(name)) || redactSecretsInText(name) !== name;
  return name && name.length <= LONGEST_NAME && !isAboutThisTime ? name : undefined;
}
