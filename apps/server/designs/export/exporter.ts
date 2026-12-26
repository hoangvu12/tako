import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { inWrittenOrder } from "../../../../packages/shared/design/canvas-order.ts";
import type { Design, DesignNode } from "../../../../packages/shared/design/design.ts";
import { isPictureFormat, type DesignExportFormat, type DesignExportScale, type DesignPictureFormat } from "../../../../packages/shared/design/export.ts";
import { plainDesign } from "../../../../packages/shared/design/plain.ts";
import { filesOf } from "../../../../packages/shared/design-drawing/files.ts";
import { isBundled } from "../../../../packages/shared/design-drawing/fonts.ts";
import { browserForOwnPages } from "../../browser-engine.ts";
import { noBrowser, printed } from "../../browser/chrome/print.ts";
import { chromeHost } from "../../browser/chrome/resolve.ts";
import { drawingFile } from "../drawing-files.ts";
import { filesFolder, isKeptImage, keptSheet } from "../kept-files.ts";
import { createPainter } from "../painter.ts";
import { screenWith } from "../placing.ts";
import { hasEmoji } from "./font-faces.ts";
import { pageImage } from "./images.ts";
import type { ExportJob, ExportReply, PageLinks } from "./jobs.ts";
import { createUniqueNames, fileName, webName } from "./names.ts";
import { bookOf, STYLES_FILE, stylesFor, type Sheet } from "./page.ts";
import { write } from "./saving.ts";

export interface ExportOrder { format: DesignExportFormat; scale: DesignExportScale; node?: string }
export interface ExportedFile { name: string; bytes: Uint8Array | string; screen?: { w?: number; h?: number; pages?: number; asPictures?: string[] } }
export interface ExportProgress { screensDone: number }
export type Exported = ExportedFile | ExportProgress;

const SCREEN_MS = 120_000;
const FILES = "files", BOOK = "book.html";
const EXTENSIONS: Record<DesignPictureFormat, string> = { png: "png", jpeg: "jpg", webp: "webp" };

function nodesIn(design: Design, id: string): DesignNode[] {
  const node = design.nodes[id]!;
  return [node, ...(node.children ?? []).flatMap((child) => nodesIn(design, child))];
}

const onlyScreen = (design: Design, id: string): Design => ({ ...design, screens: [id], nodes: Object.fromEntries(nodesIn(design, id).map((node) => [node.id, node])) });

export const exportsFolder = (dir: string): string => join(dirname(dir), "tmp", "design-exports");

export function createExporter(dir: string, computer = () => chromeHost({ dataDir: dirname(dir) })) {
  const paintBesideTheChats = createPainter(SCREEN_MS);
  const order = <Kind extends "picture" | "svg" | "page" | "sheet">(design: Design, screen: string, exports: ExportJob["exports"]) =>
    paintBesideTheChats<ExportReply<Kind>>({ exports, design: onlyScreen(design, screen), folder: filesFolder(dir, design.botId) } satisfies ExportJob);

  async function* pictures(design: Design, screens: readonly string[], { format, scale, node }: ExportOrder & { format: DesignPictureFormat }): AsyncGenerator<ExportedFile> {
    const unique = createUniqueNames();
    const ending = `${scale === 1 ? "" : `@${scale}x`}.${EXTENSIONS[format]}`;
    for (const [nth, screen] of screens.entries()) {
      const id = node ?? screen, { name, type } = design.nodes[id]!;
      const reply = await order<"picture">(design, screen, { as: format, scale, node: id });
      if ("problem" in reply) throw new Error(reply.problem);
      const { bytes, w, h } = reply;
      yield { name: `${unique(fileName(name, id === screen ? `screen-${nth + 1}` : type))}${ending}`, bytes, screen: { w, h } };
    }
  }

  async function* svgs(design: Design, screens: readonly string[], node?: string): AsyncGenerator<ExportedFile> {
    const unique = createUniqueNames();
    for (const [nth, screen] of screens.entries()) {
      const id = node ?? screen, { name, type } = design.nodes[id]!;
      const reply = await order<"svg">(design, screen, { as: "svg", node: id });
      if ("problem" in reply) throw new Error(reply.problem);
      const { text, ...about } = reply;
      yield { name: `${unique(fileName(name, id === screen ? `screen-${nth + 1}` : type))}.svg`, bytes: text, screen: about };
    }
  }

  async function* besidePages(design: Design, screens: readonly string[]): AsyncGenerator<ExportedFile, PageLinks> {
    const kept = filesFolder(dir, design.botId), nodes = screens.flatMap((id) => nodesIn(design, id));
    const unique = createUniqueNames(), urls: Record<string, string> = {}, pixelsAcross: Record<string, number> = {};
    const { css, fontFiles } = stylesFor(nodes, (family) => keptSheet(kept, family), (file) => `${FILES}/${basename(file)}`);
    for (const file of new Set(fontFiles)) {
      const from = isBundled(file) ? drawingFile(file) : join(kept, file);
      if (existsSync(from)) yield { name: `${FILES}/${basename(file)}`, bytes: await readFile(from) };
    }
    for (const node of nodes) {
      for (const file of filesOf(node).filter((one) => isKeptImage(one) && !urls[one])) {
        const image = await pageImage(kept, file);
        urls[file] = `${FILES}/${unique(webName(node.name, "image"))}${image.extension}`;
        if (image.pixelsAcross) pixelsAcross[file] = image.pixelsAcross;
        if (image.bytes) yield { name: urls[file], bytes: image.bytes };
      }
    }
    yield { name: STYLES_FILE, bytes: css };

    return { urls, pixelsAcross, withEmoji: hasEmoji(nodes) };
  }

  async function* pages(design: Design, screens: readonly string[]): AsyncGenerator<ExportedFile> {
    const links = yield* besidePages(design, screens), unique = createUniqueNames();
    for (const [nth, screen] of screens.entries()) {
      const { html } = await order<"page">(design, screen, { as: "html", ...links });
      yield { name: `${screens.length === 1 ? "index" : unique(webName(design.nodes[screen]!.name, `screen-${nth + 1}`))}.html`, bytes: html, screen: {} };
    }
  }

  async function* book(design: Design, screens: readonly string[], title: string): AsyncGenerator<Exported> {
    const links = yield* besidePages(design, screens), sheets: Sheet[] = [];
    for (const [nth, screen] of screens.entries()) {
      const sheet = await order<"sheet">(design, screen, { as: "sheet", nth, ...links });
      if ("problem" in sheet) throw new Error(sheet.problem);
      for (const picture of sheet.glass) yield picture;
      yield { screensDone: sheets.push(sheet) };
    }
    yield { name: BOOK, bytes: bookOf(title, sheets) };
  }

  async function* pdf(design: Design, screens: readonly string[], title: string): AsyncGenerator<Exported> {
    const host = computer(), executable = browserForOwnPages(host), exports = exportsFolder(dir);
    if (!executable) throw new Error(noBrowser(host));
    await mkdir(exports, { recursive: true, mode: 0o700 });
    const folder = await mkdtemp(join(exports, "print-"));
    try {
      for await (const made of book(design, screens, title)) {
        if ("screensDone" in made) yield made;
        else await write(folder, made);
      }
      const bytes = yield* printed(executable, join(folder, BOOK), folder, { screensDone: screens.length });
      yield { name: `${fileName(title, "design")}.pdf`, bytes, screen: { pages: screens.length } };
    } finally {
      await rm(folder, { recursive: true, force: true, maxRetries: 5 });
    }
  }

  return async function* exported(stored: Design, { format, scale, node }: ExportOrder): AsyncGenerator<Exported> {
    const design = plainDesign(stored), name = JSON.stringify(design.name);
    if (!design.screens.length) throw new Error(`${name} has no Screens yet.`);
    const screen = node === undefined ? undefined : screenWith(design, node);
    if (node !== undefined && !screen) {
      throw new Error(Object.hasOwn(stored.nodes, node) ? `${node} is in a Shared part, which lies nowhere on the Canvas. Export a placement of it.` : `There is no node with the id ${JSON.stringify(node)} in ${name}.`);
    }
    const screens = screen === undefined ? inWrittenOrder(design) : [screen];
    if (format === "svg") return yield* svgs(design, screens, node);
    if (isPictureFormat(format)) return yield* pictures(design, screens, { format, scale, node });
    if (screen !== node) throw new Error(`${format === "pdf" ? "A PDF" : "HTML"} is made of whole Screens, and ${JSON.stringify(node)} is a part of ${JSON.stringify(screen)}. Export that one, or this part as a picture or an SVG.`);
    yield* format === "pdf" ? pdf(design, screens, (screen && design.nodes[screen]!.name) ?? design.name) : pages(design, screens);
  };
}

export type Exporter = ReturnType<typeof createExporter>;
