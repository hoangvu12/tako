import type { SubPage } from "@/components/molecules/sub-page";
import { t } from "@/lib/i18n";
import { separatorOf } from "@/lib/brief-path";

const ADD = "add-project";
const PROJECT = "project:";

export type Level =
  | { at: "start" }
  | { at: "device"; id: string; name: string }
  | { at: "place"; path: string; name: string; isHome: boolean }
  | { at: "folder"; path: string; name: string }
  | { at: "github"; name: string };

export const projectPage = (id: string, name: string): SubPage => ({ id: `${PROJECT}${id}`, title: name });
export const projectOnPage = (page: string | undefined) => (page?.startsWith(PROJECT) ? page.slice(PROJECT.length) : undefined);

export const levelPage = (level: Level, isForFolder: boolean): SubPage => ({ id: `${ADD}:${JSON.stringify(level)}`, title: t(isForFolder ? "projects.chooseFolder" : "projects.add") });
export const addPage = (): SubPage => levelPage({ at: "start" }, false);
export const levelOnPage = (page: string | undefined): Level | undefined => (page?.startsWith(`${ADD}:`) ? JSON.parse(page.slice(ADD.length + 1)) as Level : undefined);

export const joined = (folder: string, name: string): string => (folder.endsWith(separatorOf(folder)) ? folder + name : folder + separatorOf(folder) + name);

export function foldersBetween(above: string, folder: string): Level[] {
  const names = folder.slice(above.length).split(separatorOf(folder)).filter(Boolean);
  return names.map((name, at) => ({ at: "folder", name, path: names.slice(0, at + 1).reduce(joined, above) }));
}
