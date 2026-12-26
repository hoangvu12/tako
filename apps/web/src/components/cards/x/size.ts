import type { XLinkBox, XPhoto, XPost, XProfile, XQuotedPost } from "../../../../../../packages/shared/cards/x";
import { ordinaryWidth } from "../frame/layout";
import type { CardLayout, CardSize } from "../view";

export interface QuotedLayout { height: number; textHeight: number; photosHeight: number }
export interface LinkBoxLayout { height: number; picture: number; title: number }

export interface XLayout extends CardLayout {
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
export const BODY_TEXT = { size: 14, line: 20, weight: 400 };
export const QUOTED_TEXT = { size: 13, line: 18, weight: 400, lines: 6 };
export const LINK_TITLE = { size: 13, line: 18, weight: 600, lines: 2 };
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

function tall(text: string | undefined, width: number, font: { size: number; line: number; weight: number; lines?: number }): number {
  if (!text) return 0;
  const probe = document.createElement("div");
  probe.style.cssText = `position:absolute;visibility:hidden;top:0;left:-9999px;width:${width}px;font:${font.weight} ${font.size}px/${font.line}px ${getComputedStyle(document.body).fontFamily};letter-spacing:0;white-space:pre-wrap;overflow-wrap:anywhere`;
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

function quotedLayout({ text, photos }: XQuotedPost, width: number): QuotedLayout {
  const inner = width - 2 * INNER_PAD;
  const words = tall(text, inner, QUOTED_TEXT);
  const pictures = photosTall(photos, inner);
  return { textHeight: words, photosHeight: pictures, height: 2 * INNER_PAD + QUOTED_HEAD + (words && QUOTED_GAP + words) + (pictures && QUOTED_GAP + pictures) };
}

function linkBoxLayout({ title, picture }: XLinkBox, width: number): LinkBoxLayout {
  const pictureTall = picture ? Math.round((width - 1) / LINK_PICTURE_SHAPE * 2) / 2 : 0;
  const titleTall = tall(title, width - 2 * INNER_PAD, LINK_TITLE);
  return { picture: pictureTall, title: titleTall, height: pictureTall + 2 * INNER_PAD + LINK_SITE + LINK_GAP + titleTall };
}

const below = (height: number): number => height && GAP + height;

function postLayout(post: XPost, width: number): XLayout {
  const inner = width - 2 * PAD;
  const textHeight = tall(shownText(post.text), inner, BODY_TEXT);
  const photosHeight = photosTall(post.photos, inner);
  const quoted = post.quoted && quotedLayout(post.quoted, inner);
  const linkBox = post.linkBox && linkBoxLayout(post.linkBox, inner);
  const height = PAD + HEAD + below(textHeight) + below(photosHeight) + below(quoted?.height ?? 0) + below(linkBox?.height ?? 0) + GAP + COUNTS + PAD;
  return { width, height, textHeight, photosHeight, bannerHeight: 0, ...(quoted ? { quoted } : {}), ...(linkBox ? { linkBox } : {}) };
}

function profileLayout({ bio, place, joinedAt, counts }: XProfile, width: number): XLayout {
  const bannerHeight = width / BANNER_SHAPE;
  const textHeight = tall(shownText(bio), width - 2 * PAD, BODY_TEXT);
  const lines = (place !== undefined || joinedAt !== undefined ? 1 : 0) + (counts ? 1 : 0);
  return { width, textHeight, photosHeight: 0, bannerHeight, height: bannerHeight + FACE_BELOW_BANNER + PROFILE_BODY_ENDS + PROFILE_NAMES + below(textHeight) + lines * (GAP + PROFILE_LINE) + PROFILE_BUTTONS };
}

export const size: CardSize<"x", XLayout> = (card, room) => {
  const width = Math.min(WIDEST, ordinaryWidth(room));
  return "post" in card ? postLayout(card.post, width) : profileLayout(card.profile, width);
};
