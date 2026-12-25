import { readFileSync } from "node:fs";
import { CardRefusal } from "../../../packages/shared/cards/card.ts";
import { postFromRead, profileFromRead, x, type XAsked, type XCard } from "../../../packages/shared/cards/x.ts";
import { UNFURL_USER_AGENT } from "../link-preview/sites.ts";
import { readShownPost, readShownProfile, type XGet } from "../x-providers/shown.ts";
import { normalizeHandle, openOnX, parsePostRef } from "../x-research.ts";
import { cardFilledByApp, type FillHelp } from "./maker.ts";

const ANSWER_BYTES = 2 * 1024 * 1024;
const ACCEPT = { json: "application/json", html: "text/html" };

const getWith = (help: FillHelp): XGet => async (url, accept) => {
  const got = await help.get(new URL(url), { limit: ANSWER_BYTES, partial: false, accept: (type) => type.includes(accept), headers: { accept: ACCEPT[accept], "accept-language": "en", "user-agent": UNFURL_USER_AGENT } });
  return got.ok ? got.body.toString("utf8") : null;
};

const nothingFromX = (what: string, url: string) =>
  new CardRefusal(`X gave nothing for this ${what} without a sign-in. Open ${url} in your browser and call again with read, or answer in text.`);

export async function fillX(asked: XAsked, get: XGet): Promise<XCard> {
  const { sentAt, read } = asked;
  const base = { kind: "x" as const, v: 1 as const, sentAt };
  if ("post" in asked) {
    const ref = parsePostRef(asked.post);
    if (!ref) throw new CardRefusal("post: must be a post's address on x.com.");
    const url = openOnX(ref);
    if (read) {
      if (!ref.handle) throw new CardRefusal("post: with read, give the address with the author's handle in it.");
      return { ...base, post: postFromRead(url, ref.handle, read, sentAt) };
    }
    const found = await readShownPost(ref, get, sentAt);
    if (!found) throw nothingFromX("post", url);
    return { ...base, post: found };
  }
  const handle = normalizeHandle(asked.profile);
  if (!handle) throw new CardRefusal("profile: must be a handle or a profile's address on x.com.");
  const url = openOnX({ handle });
  if (read) return { ...base, profile: profileFromRead(url, handle, read, sentAt) };
  const found = await readShownProfile(handle, get, sentAt);
  if (!found) throw nothingFromX("account", url);
  return { ...base, profile: found };
}

function recorded(file: string): XGet {
  const answers = JSON.parse(readFileSync(file, "utf8")) as Record<string, string>;
  return async (url) => answers[url] ?? null;
}

/** TAKO_TEST_X_ANSWERS: a file of recorded answers by address that stands in for X, so no test asks X itself. */
export const xMaker = cardFilledByApp(x, (asked, help) => fillX(asked, process.env.TAKO_TEST_X_ANSWERS ? recorded(process.env.TAKO_TEST_X_ANSWERS) : getWith(help)));
