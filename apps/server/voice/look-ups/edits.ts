import { z } from "zod";

import { lineDiff } from "../../../../packages/shared/line-diff.ts";
import type { WireTask } from "../../../../packages/shared/wire.ts";
import { readArguments, shortText } from "./arguments.ts";
import { EDITS, REPORT_CHARS, type LookUp, type LookUpReaders, type Report } from "./contract.ts";
import { isFileEdit, isObject, isRecent, parsed, pathOf, recentThreads, stepsOf, textField, type Fields, type Step } from "./steps.ts";
import { clipEnd, clipStart, fitReport, oneLine, timeSpan } from "./text.ts";

const PATH_CHARS = 100;
const LINE_CHARS = 120;
const LINES_OF_ONE_EDIT = 12;
const FILES_CHARS = 900;

const given = z.object({ file: shortText.optional() }).strict();

interface Edit {
  path: string;
  file: string;
  folder: string;
  at: number;
  what: "changed" | "written whole" | "deleted" | "not recorded" | "too large to compare";
  added: number;
  removed: number;
  parts: readonly string[];
}

type Change = Omit<Edit, "at" | "file" | "folder">;

const LARGEST_COMPARED = 160_000;

function changedLines(before: string, after: string): string[] | null {
  const old = before ? before.split("\n") : [], fresh = after ? after.split("\n") : [];
  let start = 0, end = 0;
  while (start < Math.min(old.length, fresh.length) && old[start] === fresh[start]) start++;
  while (end < Math.min(old.length, fresh.length) - start && old.at(-1 - end) === fresh.at(-1 - end)) end++;
  const removed = old.slice(start, old.length - end), added = fresh.slice(start, fresh.length - end);
  if (!removed.length) return added.map((line) => `+${line}`);
  if (!added.length) return removed.map((line) => `-${line}`);
  if ((removed.length + 1) * (added.length + 1) > LARGEST_COMPARED) return null;
  return lineDiff([...removed, "."].join("\n"), [...added, "."].join("\n"));
}

const linesIn = (text: string): number => text ? text.replace(/\n$/, "").split("\n").length : 0;

function changed(path: string, diff: readonly string[]): Change {
  const parts = diff.filter((line) => /^[+-]/.test(line));
  return { path, what: "changed", added: parts.filter((line) => line.startsWith("+")).length, removed: parts.filter((line) => line.startsWith("-")).length, parts };
}

function replacement(path: string, diffs: ReadonlyArray<string[] | null>): Change {
  const known = diffs.filter((diff) => diff !== null);
  return known.length < diffs.length ? { ...notRecorded(path), what: "too large to compare" } : changed(path, known.flat());
}

const written = (path: string, text: string): Change => ({ path, what: "written whole", added: linesIn(text), removed: 0, parts: [] });
const deleted = (path: string, text: string): Change => ({ path, what: "deleted", added: 0, removed: linesIn(text), parts: [] });
const notRecorded = (path: string): Change => ({ path, what: "not recorded", added: 0, removed: 0, parts: [] });

const withoutFileHeader = (diff: string): string[] => diff.replace(/^(?:diff --git .*\n|index .*\n)*--- .*\n\+\+\+ .*\n/, "").split("\n");

function readPatch(patch: string): Change[] {
  return patch.split(/^(?=\*\*\* (?:Update|Add|Delete) File: )/m).flatMap((section): Change[] => {
    const head = /^\*\*\* (Update|Add|Delete) File: (.+)\n?/.exec(section);
    if (!head) return [];
    const path = head[2]!.trim(), change = changed(path, section.slice(head[0].length).split("\n"));
    return [head[1] === "Add" ? { ...change, what: "written whole", parts: [] } : head[1] === "Delete" ? { ...change, what: "deleted", parts: [] } : change];
  });
}

function readListed(entry: unknown): Change[] {
  const path = textField(entry, "path");
  if (!isObject(entry) || !path) return [];
  if (entry.type === "diff") {
    const before = textField(entry, "oldText"), after = textField(entry, "newText") ?? "";
    return [before === undefined ? written(path, after) : replacement(path, [changedLines(before, after)])];
  }
  const diff = textField(entry, "diff") ?? "", kind = textField(entry.kind, "type") ?? textField(entry, "kind");
  if (kind === "add") return [written(path, diff)];
  return [kind === "delete" ? deleted(path, diff) : changed(path, withoutFileHeader(diff))];
}

const replaced = (fields: Fields): string[] | null =>
  changedLines(textField(fields, "old_string", "old_str", "oldText", "TargetContent") ?? "", textField(fields, "new_string", "new_str", "newText", "ReplacementContent") ?? "");

function readFields(fields: Fields): Change[] {
  const patch = textField(fields, "patch", "input", "patchText");
  if (patch?.includes("*** ")) return readPatch(patch);
  const path = textField(fields, "file_path", "path", "filePath", "notebook_path", "target_file", "TargetFile");
  if (!path) return [];
  const content = textField(fields, "content", "file_text", "CodeContent");
  if (content !== undefined) return [written(path, content)];
  const inserted = textField(fields, "new_string", "new_str");
  if (fields.old_string === "" && inserted !== undefined) return [written(path, inserted)];
  const change = replacement(path, Array.isArray(fields.edits) ? fields.edits.filter(isObject).map(replaced) : [replaced(fields)]);
  return [change.what === "changed" && !change.parts.length ? notRecorded(path) : change];
}

const FIRST_PATH = /"(?:file_path|filePath|notebook_path|TargetFile|path)"\s*:\s*"((?:[^"\\]|\\.)*)"/;

function changesIn(text: string | undefined): Change[] {
  if (!text) return [];
  const value = parsed(text);
  if (Array.isArray(value)) return value.flatMap(readListed);
  if (isObject(value)) return readFields(value);
  if (text.includes("*** Begin Patch")) return readPatch(text);
  return [];
}

function cutChange(text: string): Change[] {
  const path = FIRST_PATH.exec(text)?.[1];
  return path ? [notRecorded(path.replace(/\\(["\\/])/g, "$1"))] : [];
}

function changesOf({ tool }: Step): Change[] {
  const asked = changesIn(tool.input);
  if (asked.some(({ what }) => what !== "not recorded")) return asked;
  const answered = changesIn(tool.output);
  if (answered.length) return answered;
  return asked.length ? asked : cutChange(tool.input ?? "");
}

const forward = (path: string): string => path.replaceAll("\\", "/").replace(/\/$/, "");
const lastParts = (path: string, count: number): string => path.split("/").filter(Boolean).slice(-count).join("/");
const isAbsolute = (path: string): boolean => path.startsWith("/") || /^[A-Za-z]:/.test(path);
const PARTS_SHOWN = 3;

function placeOf(written: string, { cwd, threadId, title }: WireTask): Pick<Edit, "path" | "file" | "folder"> {
  const path = forward(written), root = cwd ? forward(cwd) : undefined;
  const folder = root ?? `the chat "${oneLine(title).replaceAll("/", " ")}"`;
  if (root !== undefined && path.startsWith(`${root}/`)) return { path: path.slice(root.length + 1), file: path, folder };
  if (isAbsolute(path)) {
    const shown = lastParts(path, PARTS_SHOWN);
    return { path: shown, file: path, folder: path.slice(0, -shown.length) };
  }
  return { path, file: `${root ?? threadId}/${path}`, folder };
}

function editsIn(thread: WireTask, readers: LookUpReaders): Edit[] {
  const edits = stepsOf(thread, readers).filter(({ tool, at }) => isFileEdit(tool) && tool.ok === true && isRecent(at, readers))
    .flatMap((step) => changesOf(step).map((change): Edit => ({ ...change, ...placeOf(change.path, thread), at: step.at })));
  const isKnown = ({ file, path }: Edit) => edits.some((edit) => edit.file === file || edit.file.endsWith(`/${path}`));
  const noticed = pathOf(thread, readers).filter(({ at }) => isRecent(at, readers)).flatMap(({ digest, at }) => [
    ...[...digest?.files?.changed ?? [], ...digest?.files?.added ?? []].map(notRecorded),
    ...(digest?.files?.deleted ?? []).map((path) => deleted(path, "")),
  ].map((change): Edit => ({ ...change, ...placeOf(change.path, thread), at })));
  return [...edits, ...noticed.filter((edit) => !isKnown(edit))];
}

function shortestApart(folder: string, others: readonly string[]): string {
  const longest = folder.split("/").length;
  let count = 1;
  while (count < longest && others.some((other) => lastParts(other, count) === lastParts(folder, count))) count++;
  return lastParts(folder, count);
}

function namesOf(edits: readonly Edit[]): Map<string, string> {
  const files = new Map(edits.map((edit) => [edit.file, edit]));
  return new Map([...files].map(([file, { path, folder }]) => {
    const others = [...files.values()].filter((edit) => edit.path === path && edit.file !== file).map((edit) => edit.folder);
    const name = clipStart(oneLine(path), PATH_CHARS);
    return [file, others.length ? `${name} in ${clipStart(oneLine(shortestApart(folder, others)), PATH_CHARS)}` : name];
  }));
}

function isWanted({ path, file }: Edit, name: string, wanted: string): boolean {
  const [ownPath, ownFile] = [path.toLowerCase(), file.toLowerCase()];
  return ownPath.includes(wanted) || name.toLowerCase().includes(wanted) || `/${ownFile}`.endsWith(`/${wanted}`) || (!isAbsolute(file) && wanted.endsWith(`/${ownPath}`));
}

const WHAT_SAID = { changed: "", "written whole": "written whole", deleted: "deleted", "not recorded": "changed, how much is not recorded", "too large to compare": "changed, too large to compare" } as const;

function fileLine(name: string, edits: readonly Edit[], now: number): string {
  const [last] = edits;
  const added = edits.reduce((sum, edit) => sum + edit.added, 0), removed = edits.reduce((sum, edit) => sum + edit.removed, 0);
  const isPartlyCounted = edits.some(({ what }) => what === "not recorded" || what === "too large to compare");
  const counts = added || removed ? `${isPartlyCounted ? "in the other edits " : ""}lines added ${added}, removed ${removed}` : "";
  const words = [...new Set(edits.map(({ what }) => WHAT_SAID[what]))];
  return `${name}: ${[...words, counts].filter(Boolean).join(", ") || "changed"}, last ${timeSpan(now - last!.at)} ago`;
}

function partsBlock(name: string, { parts }: Edit): string {
  const shown = parts.slice(0, LINES_OF_ONE_EDIT).map((line) => clipEnd(`${line[0]} ${oneLine(line.slice(1))}`, LINE_CHARS));
  return [`In ${name}:`, ...shown, ...(parts.length > shown.length ? [`(${parts.length - shown.length} more lines)`] : [])].join("\n");
}

export const lookAtEdits: LookUp<Report> = {
  ...EDITS,
  async answer(args, call, readers) {
    const read = readArguments(given, args);
    if ("refused" in read) return read;
    const wanted = read.given.file?.replaceAll("\\", "/").replace(/^\.\//, "").toLowerCase();
    const every = recentThreads(call, readers).flatMap((thread) => editsIn(thread, readers)).sort((a, b) => b.at - a.at);
    const names = namesOf(every);
    const edits = every.filter((edit) => !wanted || isWanted(edit, names.get(edit.file)!, wanted));
    if (!edits.length) return { report: wanted ? "No recent change to a file with that name is recorded." : "No changed files are recorded for the last seven days." };
    const files = [...new Set(edits.map(({ file }) => file))];
    const list = fitReport(files.map((file) => fileLine(names.get(file)!, edits.filter((edit) => edit.file === file), readers.now())), FILES_CHARS);
    const parts = edits.filter((edit) => edit.parts.length > 0).map((edit) => partsBlock(names.get(edit.file)!, edit));
    return { report: parts.length ? `${list}\n\n${fitReport(parts, REPORT_CHARS - list.length - 2)}` : list };
  },
};
