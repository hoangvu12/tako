import { basename } from "node:path";

import { ignoreRefusal, waitFor, type Desktop, type DesktopElement, type DesktopWindow } from "./desktop.ts";
import { SetupProblem } from "./problems.ts";

const OPENS_MS = 20_000;
const OPENS_LATE_MS = 3_000;
const DIALOG_CLOSES_MS = 10_000;
const MOST_TABS = 5;

/** Its title tells it from the browser's popups and from a window the person opens at the same moment. */
const TITLE = "Tako";
const FIRST_PAGE = `data:text/html,<title>${TITLE}</title>`;

// Windows' own ids in its folder dialog.
const FOLDER_FIELD = "1152";
const OK = "1";
const CANCEL = "2";

export interface FolderDialog {
  id: string;
  field: DesktopElement;
}

export async function windowsOf(desktop: Desktop, program: string): Promise<DesktopWindow[]> {
  const name = basename(program).toLowerCase();
  return (await desktop.windows()).filter((window) => window.app_name.toLowerCase() === name);
}

export async function startBrowser(desktop: Desktop, program: string, front: DesktopWindow | null): Promise<void> {
  await desktop.launch(program);
  const opened = await waitFor(async () => (await windowsOf(desktop, program)).find(({ title }) => title) ?? null, OPENS_MS);
  if (!opened) throw new SetupProblem("no-window");
  await desktop.giveFrontBack(front, opened.id);
}

/** The window of Tako's own in the person's browser, and the folder dialog it opens there. */
export class SetupWindow {
  readonly #program: string;
  #before: Set<string> | null = null;
  #beforeDialog: Set<string> | null = null;
  #id: string | null = null;

  constructor(program: string) {
    this.#program = program;
  }

  async open(desktop: Desktop, front: DesktopWindow | null): Promise<string> {
    this.#before = await this.#ids(desktop);
    await desktop.launch(this.#program, "--new-window", FIRST_PAGE);
    this.#id = await waitFor(() => this.#look(desktop), OPENS_MS);
    if (!this.#id) throw new SetupProblem("no-window");
    await desktop.giveFrontBack(front, this.#id);
    return this.#id;
  }

  async isOpen(desktop: Desktop, id = this.#id): Promise<boolean> {
    return (await windowsOf(desktop, this.#program)).some((window) => window.id === id);
  }

  async openDialog(desktop: Desktop, button: DesktopElement): Promise<void> {
    this.#beforeDialog = await this.#ids(desktop);
    await desktop.click(button.ref_id!);
  }

  async openedByDialogButton(desktop: Desktop): Promise<DesktopWindow[]> {
    return (await windowsOf(desktop, this.#program)).filter(({ id, title }) => title && !this.#beforeDialog!.has(id));
  }

  async folderDialog(desktop: Desktop): Promise<FolderDialog | null> {
    for (const { id } of await this.openedByDialogButton(desktop)) {
      const [field] = await desktop.find(id, { native_id: FOLDER_FIELD, role: "textfield" }).catch(ignoreRefusal) ?? [];
      if (field) return { id, field };
    }
    return null;
  }

  async choose(desktop: Desktop, { id, field }: FolderDialog, folder: string): Promise<void> {
    await desktop.setValue(field.ref_id!, folder);
    if (!await this.#leaveDialog(desktop, id, OK)) throw new SetupProblem("unknown-page");
    this.#beforeDialog = null;
  }

  /** Never takes the front window. After a Stop, a window or the dialog can still be about to open. */
  async close(desktop: Desktop): Promise<void> {
    if (!this.#before) return;
    this.#id ??= await waitFor(() => this.#look(desktop), OPENS_LATE_MS);
    if (!this.#id) return;
    const dialog = this.#beforeDialog && await waitFor(() => this.folderDialog(desktop), OPENS_LATE_MS);
    if (dialog) await this.#leaveDialog(desktop, dialog.id, CANCEL);
    for (let tabs = 0; tabs < MOST_TABS && await this.isOpen(desktop); tabs++) await this.#closeTab(desktop, this.#id).catch(ignoreRefusal);
  }

  async #ids(desktop: Desktop): Promise<Set<string>> {
    return new Set((await windowsOf(desktop, this.#program)).map(({ id }) => id));
  }

  async #look(desktop: Desktop): Promise<string | null> {
    return (await windowsOf(desktop, this.#program)).find(({ id, title }) => title.startsWith(TITLE) && !this.#before!.has(id))?.id ?? null;
  }

  async #leaveDialog(desktop: Desktop, dialog: string, button: typeof OK | typeof CANCEL): Promise<boolean> {
    const [found] = await desktop.find(dialog, { native_id: button, role: "button" });
    if (!found) return false;
    await desktop.click(found.ref_id!);
    return await waitFor(async () => await this.isOpen(desktop, dialog) ? null : true, DIALOG_CLOSES_MS) ?? false;
  }

  async #closeTab(desktop: Desktop, window: string): Promise<void> {
    const inTab = (button: DesktopElement) => button.path.some((step) => step.startsWith("tab:"));
    const buttons = await desktop.find(window, { role: "button", limit: 0 });
    // A tab's other buttons are switched off, as "Mute tab" is without sound, or have no name.
    const close = buttons.find((button) => inTab(button) && button.name && !button.states.includes("disabled"));
    if (close) await desktop.click(close.ref_id!);
  }
}
