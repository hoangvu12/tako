import type { XLinkBox, XPhoto, XPost, XProfile, XQuotedPost } from "../../../../../../../packages/shared/cards/x";
import { ordinaryWidth } from "@/components/organisms/found-cards/frame/layout";
import type { CardLayout, CardSize } from "@/components/organisms/found-cards/view";

export interface QuotedLayout { height: number; textHeight: number; photosHeight: number }
export interface LinkBoxLayout { height: number; picture: number }

export interface XLayout extends CardLayout {
  fontFamily: string;
  textHeight: number;
  photosHeight: number;
  quoted?: QuotedLayout;
  linkBox?: LinkBoxLayout;
  bannerHeight: number;
}

const WIDEST = 414;
export const PAD = 16;
export const GAP = 12;
const HEAD = 40;
const COUNTS = 20;
const BODY_TEXT = { size: 14, line: 20, weight: 400 };
const QUOTED_TEXT = { size: 13, line: 18, weight: 400, lines: 6 };
const LINK_TITLE = { size: 13, line: 18, weight: 600, lines: 2 };
export const INNER_PAD = 12.5;
const QUOTED_HEAD = 20;
const QUOTED_GAP = 8;
const LINK_SITE = 18;
const LINK_GAP = 6;
const LINK_PICTURE_SHAPE = 1.91;
export const PHOTO_GAP = 2;
const BANNER_SHAPE = 27 / 8;
export const FACE_BELOW_BANNER = 32;
const PROFILE_NAMES = 48;
const PROFILE_LINE = 18;
const PROFILE_BODY_ENDS = 12 + 6;
const PROFILE_BUTTONS = 10 + 36 + 16;

const LINK = /https?:\/\/\S+|(?<![\w@])@\w{1,15}\b/gu;
const LONGEST_ADDRESS = 40;

export interface TextPart { shown: string; url?: string }

export function textParts(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let read = 0;
  for (const found of text.matchAll(LINK)) {
    const link = found[0].replace(/[.,;:!?)\]]+$/u, "");
    parts.push({ shown: text.slice(read, found.index) });
    if (link.startsWith("@")) parts.push({ shown: link, url: `https://x.com/${link.slice(1)}` });
    else {
      const plain = link.replace(/^https?:\/\//u, "").replace(/\/$/u, "");
      parts.push({ shown: plain.length > LONGEST_ADDRESS ? `${plain.slice(0, LONGEST_ADDRESS)}…` : plain, url: link });
    }
    read = found.index + link.length;
  }
  parts.push({ shown: text.slice(read) });
  return parts.filter(({ shown }) => shown !== "");
}

const shownText = (text: string | undefined): string | undefined => text && textParts(text).map(({ shown }) => shown).join("");

interface Measured { width: number; fontFamily: string }

function familiesLoadedFor(text: string): string {
  const families = getComputedStyle(document.body).fontFamily.split(",").map((family) => family.trim());
  return families.filter((family) => document.fonts.check(`${BODY_TEXT.size}px ${family}`, text)).join(", ");
}

function tall(text: string | undefined, { width, fontFamily }: Measured, font: { size: number; line: number; weight: number; lines?: number }): number {
  if (!text) return 0;
  const probe = document.createElement("div");
  probe.style.cssText = `position:absolute;visibility:hidden;top:0;left:-9999px;width:${width}px;font:${font.weight} ${font.size}px/${font.line}px ${fontFamily};letter-spacing:0;white-space:pre-wrap;overflow-wrap:anywhere`;
  probe.textContent = text;
  document.body.append(probe);
  const height = probe.getBoundingClientRect().height;
  probe.remove();
  return font.lines ? Math.min(height, font.lines * font.line) : height;
}

function photosTall(photos: XPhoto[] | undefined, width: number): number {
  if (!photos) return 0;
  return photos.length === 1 ? width * 5 / 8 : photos.length === 2 ? (width - 1 - PHOTO_GAP) / 2 + 1 : width;
}

function quotedLayout({ text, photos }: XQuotedPost, { width, fontFamily }: Measured): QuotedLayout {
  const inner = width - 2 * INNER_PAD;
  const words = tall(text, { width: inner, fontFamily }, QUOTED_TEXT);
  const pictures = photosTall(photos, inner);
  return { textHeight: words, photosHeight: pictures, height: 2 * INNER_PAD + QUOTED_HEAD + (words && QUOTED_GAP + words) + (pictures && QUOTED_GAP + pictures) };
}

function linkBoxLayout({ title, picture }: XLinkBox, { width, fontFamily }: Measured): LinkBoxLayout {
  const pictureTall = picture ? Math.round((width - 1) / LINK_PICTURE_SHAPE * 2) / 2 : 0;
  return { picture: pictureTall, height: pictureTall + 2 * INNER_PAD + LINK_SITE + LINK_GAP + tall(title, { width: width - 2 * INNER_PAD, fontFamily }, LINK_TITLE) };
}

const below = (height: number): number => height && GAP + height;

function postLayout(post: XPost, width: number): XLayout {
  const text = shownText(post.text);
  const fontFamily = familiesLoadedFor([text, post.quoted?.text, post.linkBox?.title, post.author.name, post.quoted?.author.name].join(" "));
  const inner = { width: width - 2 * PAD, fontFamily };
  const textHeight = tall(text, inner, BODY_TEXT);
  const photosHeight = photosTall(post.photos, inner.width);
  const quoted = post.quoted && quotedLayout(post.quoted, inner);
  const linkBox = post.linkBox && linkBoxLayout(post.linkBox, inner);
  const height = PAD + HEAD + below(textHeight) + below(photosHeight) + below(quoted?.height ?? 0) + below(linkBox?.height ?? 0) + GAP + COUNTS + PAD;
  return { width, height, fontFamily, textHeight, photosHeight, bannerHeight: 0, ...(quoted ? { quoted } : {}), ...(linkBox ? { linkBox } : {}) };
}

function profileLayout({ person, bio, place, joinedAt, counts }: XProfile, width: number): XLayout {
  const bannerHeight = width / BANNER_SHAPE;
  const text = shownText(bio);
  const fontFamily = familiesLoadedFor([text, person.name, place].join(" "));
  const textHeight = tall(text, { width: width - 2 * PAD, fontFamily }, BODY_TEXT);
  const lines = (place !== undefined || joinedAt !== undefined ? 1 : 0) + (counts ? 1 : 0);
  return { width, fontFamily, textHeight, photosHeight: 0, bannerHeight, height: bannerHeight + FACE_BELOW_BANNER + PROFILE_BODY_ENDS + PROFILE_NAMES + below(textHeight) + lines * (GAP + PROFILE_LINE) + PROFILE_BUTTONS };
}

export const size: CardSize<"x", XLayout> = (card, room) => {
  const width = Math.min(WIDEST, ordinaryWidth(room));
  return "post" in card ? postLayout(card.post, width) : profileLayout(card.profile, width);
};
