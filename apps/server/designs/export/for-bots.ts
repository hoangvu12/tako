import { mkdir, rm } from "node:fs/promises";
import { join, posix } from "node:path";
import type { Design } from "../../../../packages/shared/design/design.ts";
import { VM_WORKSPACE_GUEST } from "../../container-computer.ts";
import type { BotFolders } from "../../pages/bundle.ts";
import { workspaceDir } from "../../workspace.ts";
import type { Exporter, ExportOrder, MadeFile } from "./exporter.ts";
import { webName } from "./names.ts";

const PLACE = ["files", "designs"];
const MOST_LISTED = 50;
const ABOUT_PAGES = `
Their styles are in styles.css, and their images and fonts in files/, beside them.
In a project that exists, build this with its own components and named values. Words, sizes and images are exact here. A picture of your page beside one of the Screen, at the same width, shows what differs.`;

interface Caller { botId: string; folders: BotFolders; active(): boolean }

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

const listed = (folder: string, files: readonly MadeFile[]) => [
  ...files.slice(0, MOST_LISTED).map(({ name, w, h }) => `${folder}/${name}${w ? ` | ${w} x ${h}` : ""}`),
  ...(files.length > MOST_LISTED ? [`And ${files.length - MOST_LISTED} more in ${folder}`] : []),
].join("\n");

export function createBotExports(exporter: Exporter) {
  return async ({ botId, folders, active }: Caller, design: Design, order: ExportOrder): Promise<{ text: string } | { problem: string }> => {
    const { vmWorkspace } = await folders();
    const parent = join(vmWorkspace ?? workspaceDir(botId), ...PLACE);
    const name = await newFolder(parent, webName(design.name, "design")), into = join(parent, name);
    const made = await exporter.export(design, order, { into, wanted: active }).catch((error: Error) => ({ problem: error.message }));
    if (!("files" in made)) {
      await rm(into, { recursive: true, force: true });
      return "problem" in made ? made : { problem: "This turn ended before the export was done, so nothing was kept." };
    }
    const shown = vmWorkspace ? posix.join(VM_WORKSPACE_GUEST, ...PLACE, name) : into;
    return { text: `${listed(shown, made.files)}${order.format === "html" ? ABOUT_PAGES : ""}` };
  };
}
