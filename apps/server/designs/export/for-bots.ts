import { mkdir, rm } from "node:fs/promises";
import { join, posix } from "node:path";
import { z } from "zod";
import type { Design } from "../../../../packages/shared/design/design.ts";
import { VM_WORKSPACE_GUEST } from "../../container-computer.ts";
import type { BotFolders } from "../../pages/bundle.ts";
import { workspaceDir } from "../../workspace.ts";
import type { Exporter, ExportOrder } from "./exporter.ts";
import { webName } from "./names.ts";
import { saveIn, type ExportedFiles, type SavedScreen } from "./saving.ts";
import { picturesNote } from "./svg-note.ts";

const PLACE = ["files", "designs"];
const MOST_LISTED = 50;
const MOST_CARRIED_MB = 50;
const ABOUT_PAGES = `
Their styles are in styles.css, and their images and fonts in files/, beside them.
In a project that exists, build this with its own components and named values. Words, sizes and images are exact here. A picture of your page beside one of the Screen, at the same width, shows what differs.`;

export interface BotExport { folder: string; files: ExportedFiles; about: string }

export const exportForBot = (exporter: Exporter, design: Design, order: ExportOrder): BotExport =>
  ({ folder: webName(design.name, "design"), files: exporter(design, order), about: order.format === "html" ? ABOUT_PAGES : "" });

const nameThatStaysInTheFolder = z.string().regex(/^(?:files\/)?[^/\\]*[^/\\.][^/\\]*$/);
export const carriedExport = z.object({
  folder: nameThatStaysInTheFolder, about: z.string(),
  files: z.array(z.object({
    name: nameThatStaysInTheFolder, base64: z.string(),
    screen: z.object({ w: z.number().optional(), h: z.number().optional(), pages: z.number().optional(), asPictures: z.array(z.string()).optional() }).optional(),
  })),
});

export async function carried({ files, ...rest }: BotExport): Promise<z.infer<typeof carriedExport>> {
  const all: z.infer<typeof carriedExport>["files"] = [];
  let total = 0;
  for await (const made of files) {
    if ("screensDone" in made) continue;
    const { bytes, ...file } = made;
    const data = Buffer.from(bytes);
    total += data.length;
    if (total > MOST_CARRIED_MB * 1024 * 1024) throw new Error(`This export is over ${MOST_CARRIED_MB} MB, the most that goes from one device to another at once. Export one Screen at a time with node, or pictures as jpeg or webp or at a smaller scale.`);
    all.push({ ...file, base64: data.toString("base64") });
  }
  return { ...rest, files: all };
}

export const unpacked = ({ files, ...rest }: z.infer<typeof carriedExport>): BotExport =>
  ({ ...rest, files: files.map(({ base64, ...file }) => ({ ...file, bytes: Buffer.from(base64, "base64") })) });

async function newFolder(parent: string, name: string): Promise<string> {
  await mkdir(parent, { recursive: true, mode: 0o700 });
  for (let nth = 1; ; nth += 1) {
    const free = nth === 1 ? name : `${name}-${nth}`;
    try {
      await mkdir(join(parent, free), { mode: 0o700 });
      return free;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
}

const listed = (folder: string, screens: readonly SavedScreen[], note = picturesNote(screens)) => [
  ...screens.slice(0, MOST_LISTED).map(({ name, w, h, pages }) => `${folder}/${name}${w ? ` | ${w} x ${h}` : pages ? ` | ${pages} ${pages === 1 ? "page" : "pages"}` : ""}`),
  ...(screens.length > MOST_LISTED ? [`And ${screens.length - MOST_LISTED} more in ${folder}`] : []),
  ...(note ? [note] : []),
].join("\n");

export async function saveForBot({ botId, folders, active }: { botId: string; folders: BotFolders; active(): boolean }, { folder, files, about }: BotExport): Promise<{ text: string } | { problem: string }> {
  const { vmWorkspace } = await folders();
  const parent = join(vmWorkspace ?? workspaceDir(botId), ...PLACE);
  const name = await newFolder(parent, folder), into = join(parent, name);
  const saved = await saveIn(into, files, active).catch((error: Error) => ({ problem: error.message }));
  if (saved && !("problem" in saved)) return { text: `${listed(vmWorkspace ? posix.join(VM_WORKSPACE_GUEST, ...PLACE, name) : into, saved)}${about}` };
  await rm(into, { recursive: true, force: true });
  return saved ?? { problem: "This turn ended before the export was done, so nothing was kept." };
}
