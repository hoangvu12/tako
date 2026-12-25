import { createHash } from "node:crypto";
import { imageMimeOf } from "../attachments.ts";
import { openMessageFile, type OpenedMessageFile } from "../message-file.ts";
import { botFileSource, type BotFolders } from "../pages/bundle.ts";
import { fetchPublicPage, type PageFetchOptions } from "../wait-probes.ts";
import { svgItWasDrawnFrom, type KeptFiles } from "./kept-files.ts";
import type { ImageLook, imageLook } from "./picture.ts";
import { selfContainedSvg } from "./self-contained-svg.ts";
import { readFont, readSheet, sheetFile, uprightOf } from "./web-fonts.ts";

export interface Uncopied {
  images: string[];
  fontFamilies: string[];
  fontFiles: string[];
}

export interface ChatFiles {
  folders: BotFolders;
  openAttachment(path: string): Promise<OpenedMessageFile | null>;
}

export type ReadFile = (path: string) => Promise<Buffer>;

const MB = 1024 * 1024;
export const IMAGE_BYTES = 20 * MB;
const FONT_BYTES = 8 * MB;
const MEGAPIXEL = 1_000_000;
const MOST_MEGAPIXELS = 50;
const FETCH_MS = 30_000;
const AT_ONCE = 6;
const SHOWN_CHARS = 100;
const FONTS_FROM = "https://cdn.jsdelivr.net/npm/";
const USER_AGENT = "Mozilla/5.0 (compatible; image and font reader)";
const IMAGE_TYPES = "image/png,image/jpeg,image/webp,image/gif,image/svg+xml;q=0.9,*/*;q=0.1";
const EXTENSIONS: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };
const DATA = /^data:([^,]*),(.*)$/is;
const LINK = /^[a-z][a-z\d+.-]*:\/\//i;
const SVG = /^(?:\s|\uFEFF|<\?xml.*?\?>|<!--.*?-->|<!doctype[^>]*>)*<svg[\s>]/is;
const PAGE = /<!doctype html|<html/i;
const HEAD_CHARS = 10_000;

const tooBig = (most: number) => `it is over ${most / MB} MB`;
const NOT_AN_IMAGE = "it isn't a PNG, JPEG, WebP, GIF or SVG image";
const OUTSIDE = "only files in your working folder or attached to this chat can be used. Save it there first";

export class NotCopied extends Error {}
class NotThere extends NotCopied {}

const shown = (address: string) => JSON.stringify(address.length > SHOWN_CHARS ? `${address.slice(0, SHOWN_CHARS)}...` : address);
const asClause = (sentence: string) => sentence.replace(/^The page/, "the link").replace(/^That/, "that").replace(/\.$/, "");

function dataOf(type: string, data: string): Buffer {
  if (/;\s*base64\s*$/i.test(type)) return Buffer.from(data, "base64");
  try { return Buffer.from(decodeURIComponent(data)); } catch { return Buffer.from(data); }
}

export async function readChatFile(path: string, { folders, openAttachment }: ChatFiles): Promise<Buffer> {
  let opened = await openAttachment(path);
  try {
    if (!opened) {
      const { roots, vmWorkspace } = await folders();
      opened = await openMessageFile(await botFileSource(path, folders), vmWorkspace ? [vmWorkspace, ...roots] : roots);
    }
  } catch (error) {
    const { status, message } = error as Error & { status?: number };
    if (!status) throw error;
    throw new NotCopied(status === 403 ? OUTSIDE : status === 404 ? "there is no such file" : asClause(message));
  }
  try {
    if (opened.bytes > IMAGE_BYTES) throw new NotCopied(tooBig(IMAGE_BYTES));
    return await opened.handle.readFile();
  } finally {
    await opened.handle.close();
  }
}

interface Job { what: string; copy(): Promise<void> }

export interface BlockMediaDeps {
  files: KeptFiles;
  imageLook: typeof imageLook;
  web?: Pick<PageFetchOptions, "allow" | "lookup">;
  fontsFrom?: string;
}

export function createBlockMedia({ files, imageLook, web, fontsFrom = FONTS_FROM }: BlockMediaDeps) {
  async function download(link: string, maxBytes: number, accept?: string): Promise<Buffer> {
    const page = await fetchPublicPage(link, { ...web, accept, maxBytes: maxBytes + 1, timeoutMs: FETCH_MS, userAgent: USER_AGENT });
    if (page.ok && page.body.length > maxBytes) throw new NotCopied(tooBig(maxBytes));
    if (page.ok) return page.body;
    if (page.status === 404) throw new NotThere(asClause(page.error));
    throw new NotCopied(page.refused ? "only a link to a public address, without sign-in details, can be used" : asClause(page.error));
  }

  function bytesFrom(address: string, readFile: ReadFile): Promise<Buffer> {
    const data = DATA.exec(address);
    if (data) return Promise.resolve(dataOf(data[1]!, data[2]!));
    return LINK.test(address) ? download(address, IMAGE_BYTES, IMAGE_TYPES) : readFile(address);
  }

  async function lookAt(bytes: Buffer): Promise<ImageLook & { bytes: Uint8Array; extension: string; svg: string | null }> {
    const mime = imageMimeOf(bytes);
    const head = mime ? "" : bytes.toString("utf8", 0, HEAD_CHARS);
    if (!mime && !SVG.test(head)) throw new NotCopied(PAGE.test(head) ? `${NOT_AN_IMAGE} but a web page` : NOT_AN_IMAGE);
    const svg = mime ? null : selfContainedSvg(bytes.toString("utf8"));
    if (!mime && !svg) throw new NotCopied("it is an SVG that loads other files");
    const look = await imageLook(svg ? { svg } : { image: bytes });
    if (!look) throw new NotCopied("it is broken and can't be drawn");
    const megapixels = look.w * look.h / MEGAPIXEL;
    if (megapixels > MOST_MEGAPIXELS) throw new NotCopied(`it has ${Math.round(megapixels)} megapixels, and ${MOST_MEGAPIXELS} is the most`);
    return { ...look, svg, bytes: look.svgAsPng ?? bytes, extension: mime ? EXTENSIONS[mime]! : "png" };
  }

  async function copyImage(botId: string, address: string, readFile: ReadFile): Promise<string> {
    const { bytes, extension, svg, w, h } = await lookAt(await bytesFrom(address, readFile));
    const name = `img_${createHash("sha256").update(bytes).digest("hex").slice(0, 16)}_${w}x${h}.${extension}`;
    files.save(botId, name, bytes);
    if (svg) files.save(botId, svgItWasDrawnFrom(name), Buffer.from(svg));
    return name;
  }

  const readPackageFile = (path: string) => download(fontsFrom + path, FONT_BYTES);

  async function copySheet(botId: string, family: string): Promise<void> {
    files.save(botId, sheetFile(family), Buffer.from(JSON.stringify(await readSheet(family, readPackageFile))));
  }

  async function copyFont(botId: string, file: string): Promise<void> {
    const upright = uprightOf(file);
    const bytes = Buffer.from(await readFont(file, readPackageFile).catch((error: unknown) => {
      if (upright && error instanceof NotThere) return readFont(upright, readPackageFile);
      throw error;
    }));
    if (bytes.toString("latin1", 0, 4) !== "wOF2") throw new NotCopied("the link has no font");
    files.save(botId, file, bytes);
  }

  return {
    async copy(botId: string, uncopied: Uncopied, readFile: ReadFile): Promise<Record<string, string>> {
      const copies: Record<string, string> = {};
      const left: Job[] = [
        ...uncopied.images.map((address): Job => ({ what: `The image ${shown(address)}`, copy: async () => { copies[address] = await copyImage(botId, address, readFile); } })),
        ...uncopied.fontFamilies.map((family): Job => ({ what: `The font ${JSON.stringify(family)}`, copy: () => copySheet(botId, family) })),
        ...uncopied.fontFiles.map((file): Job => ({ what: `The font file ${file}`, copy: () => copyFont(botId, file) })),
      ];
      await Promise.all(Array.from({ length: AT_ONCE }, async () => {
        for (let job = left.shift(); job; job = left.shift()) {
          try {
            await job.copy();
          } catch (error) {
            left.length = 0;
            if (!(error instanceof NotCopied)) throw error;
            throw new NotCopied(`${job.what} can't be used: ${error.message}.`);
          }
        }
      }));
      return copies;
    },
  };
}

export type BlockMedia = ReturnType<typeof createBlockMedia>;
