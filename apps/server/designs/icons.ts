import { closeNames } from "../close-names.ts";
import { dataFileText } from "../packed-file.ts";
import { drawingFile, ICON_FILES, isTwoColourIcon } from "./drawing-files.ts";
import { outlineOf } from "./svg-path.ts";

interface IconFile {
  icons: Record<string, { body: string; hidden?: true; width?: number }>;
  aliases: Record<string, { parent: string }>;
}

type IconSet = keyof typeof ICON_FILES;
const SETS = Object.keys(ICON_FILES) as IconSet[];
const SET_NAMES = new Map<string, IconSet>([["lucide", "lucide"], ["phosphor", "phosphor"], ["ph", "phosphor"]]);
const SHOWN = 5;

const read = new Map<IconSet, IconFile>();
function fileOf(set: IconSet): IconFile {
  const file = read.get(set) ?? JSON.parse(dataFileText(drawingFile(ICON_FILES[set]))) as IconFile;
  read.set(set, file);
  return file;
}

function bodyOf(set: IconSet, name: string): string | undefined {
  const { icons, aliases } = fileOf(set);
  const icon = Object.hasOwn(icons, name) ? icons[name] : Object.hasOwn(aliases, name) ? icons[aliases[name]!.parent] : undefined;
  const onOwnScale = Boolean(icon?.width);
  return onOwnScale || isTwoColourIcon(name) ? undefined : icon?.body;
}

function wantedIn(text: string): { sets: readonly IconSet[]; name: string } {
  const [, prefix, rest] = /^(?:([\w-]+)[:/])?(.*)$/s.exec(text.trim())!;
  const set = SET_NAMES.get(prefix?.toLowerCase() ?? "");
  const name = rest!.replace(/([a-z\d])([A-Z])/g, "$1-$2").replace(/[\s_]+/g, "-").toLowerCase();
  return { sets: set ? [set] : SETS, name };
}

export function iconNamed(text: string): { name: string; outline: string } | null {
  const { sets, name } = wantedIn(text);
  for (const set of sets) {
    const body = bodyOf(set, name);
    if (body) return { name: `${set}:${name}`, outline: outlineOf(body) };
  }
  return null;
}

export function iconsLike(text: string): string[] {
  const { sets, name } = wantedIn(text);
  const words = name.split("-");
  return sets.flatMap((set) => {
    const names = Object.entries(fileOf(set).icons).flatMap(([one, { hidden }]) => (hidden || !bodyOf(set, one) ? [] : [one]));
    const shared = (one: string) => one.split("-").filter((word) => words.includes(word)).length;
    const alike = names.filter(shared).sort((a, b) => shared(b) - shared(a) || a.length - b.length);
    return [...new Set([...closeNames(name, names, 2), ...alike])].slice(0, Math.ceil(SHOWN / sets.length)).map((one) => `${set}:${one}`);
  });
}
