import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { Spinner } from "@/components/atoms/Spinner";
import { Button } from "@/components/atoms/Button";
import { SearchList, SearchListBar, SearchListDenseRow, SearchListGroup, SearchListGroups, SearchListKeys, type SearchStep } from "@/components/molecules/SearchList";
import { say } from "@/components/molecules/Toasts";
import { useSubPage } from "@/components/molecules/sub-page";
import { NARROW_WINDOW } from "@/components/molecules/Window";
import { Folder, Github, HardDrive, House, Monitor, Plus, Server } from "@/icons";
import { t } from "@/lib/i18n";
import { imeComposing } from "@/lib/ime-composing";
import { friendlyError } from "@/lib/plain-error";
import { briefPath } from "@/lib/brief-path";
import { useMediaQuery } from "@/lib/use-media-query";
import { useSettledText } from "@/lib/use-settled-text";
import { useDevices } from "@/state/server-data/devices";
import { useProjectLook, useProjectSaves, type ProjectToAdd } from "@/state/server-data/projects";
import type { FolderPlace } from "../../../../../../packages/shared/projects";
import type { WireDevice } from "../../../../../../packages/shared/device-link";
import { foldersBetween, joined, levelOnPage, levelPage, projectPage, type Level } from "./add-levels";

const INSIDE_A_GITHUB_REPOSITORY = /^((?:https?:\/\/)?(?:www\.)?github\.com\/[^/\s]+\/[^/\s?#]+)\/\S*$/iu;
const TYPING_PAUSE_MS = 150;
const REPOSITORY = /^(?:(?:https?|ssh|git):\/\/|[^@/\s]+@[^:/\s]+:|(?:[a-z0-9-]+\.)+[a-z]{2,}\/)\S*?([^/:\s]+)\/([^/\s?#]+?)(?:\.git)?\/?(?:[?#]\S*)?$/iu;

interface Row {
  key: string;
  icon: ReactNode;
  name: string;
  path?: string;
  end?: string;
  opens?: Level[];
  adds?: { what: ProjectToAdd; deviceId: string };
  clones?: true;
  disabled?: boolean;
}
interface Group { label?: string; counts?: boolean; rows: Row[] }

const icon = { folder: <Folder size={12} />, home: <House size={12} />, drive: <HardDrive size={12} />, github: <Github size={12} />, add: <Plus size={12} /> };
const deviceIcon = ({ alwaysOn }: WireDevice) => (alwaysOn ? <Server size={12} /> : <Monitor size={12} />);
const holds = (name: string, words: string) => name.toLowerCase().includes(words.toLowerCase());

function Marked({ text, words }: { text: string; words: string }) {
  const at = words ? text.toLowerCase().indexOf(words.toLowerCase()) : -1;
  if (at < 0) return <>{text}</>;
  return <>{text.slice(0, at)}<span className="font-semibold">{text.slice(at, at + words.length)}</span>{text.slice(at + words.length)}</>;
}

type ChooseFolder = (folder: { deviceId: string; path: string }) => Promise<unknown>;

export function FolderPages({ choose }: { choose?: ChooseFolder }) {
  const { stack = [], to = () => {} } = useSubPage();
  const levels = stack.flatMap((page) => levelOnPage(page.id) ?? []);
  const before = stack.filter((page) => !levelOnPage(page.id));
  const devices = useDevices().value?.devices;
  const at = levels.at(-1)!;
  const picked = levels.find((level) => level.at === "device");
  const self = devices?.find((device) => device.self);
  const isOnlyDevice = devices !== undefined && devices.length < 2;
  const deviceId = picked?.id ?? self?.id;
  const goTo = (next: readonly Level[]) => to([...before, ...next.map((level) => levelPage(level, choose !== undefined))]);
  if (!devices || !deviceId) return null;
  return (
    <Levels key={JSON.stringify(at)} at={at} levels={levels} devices={devices} deviceId={deviceId} isOnlyDevice={isOnlyDevice} choose={choose} goTo={goTo} onDone={(known) => to(known ? [...before, projectPage(known.id, known.name)] : before)} />
  );
}

function useRowsOf({ at, levels, devices, deviceId, isOnlyDevice, isForFolder, typed }: {
  at: Level; levels: readonly Level[]; devices: readonly WireDevice[]; deviceId: string; isOnlyDevice: boolean; isForFolder: boolean; typed: string;
}): { groups: Group[] | null; isBehindTyping: boolean; failed: Error | null; askAgain(): Promise<void> } {
  const showsLocations = at.at === "device" || (at.at === "start" && isOnlyDevice);
  const searchesHome = at.at === "place" && at.isHome && typed !== "";
  const words = useSettledText(typed, TYPING_PAUSE_MS);
  const inside = at.at === "place" || at.at === "folder" ? at : undefined;
  const recent = useProjectLook(at.at === "start" ? { at: "recent" } : null);
  const places = useProjectLook(showsLocations ? { at: "places", deviceId } : null);
  const folders = useProjectLook(inside ? { at: "folders", deviceId, path: inside.path } : null);
  const repositories = useProjectLook(at.at === "github" ? { at: "repositories", deviceId } : null);
  const found = useProjectLook(searchesHome && words ? { at: "search", deviceId, words } : null);
  const [lastFound, setLastFound] = useState<FolderPlace[]>();
  if (found.value?.folders && found.value.folders !== lastFound) setLastFound(found.value.folders);
  const isBehindTyping = searchesHome && (words !== typed || !found.value);
  const main = inside ? (searchesHome ? found : folders) : at.at === "github" ? repositories : showsLocations ? places : recent;
  const result = (groups: Group[] | null) => ({ groups: groups?.filter(({ rows }) => rows.length) ?? null, isBehindTyping, failed: groups ? null : main.whyFailed, askAgain: main.askAgain });

  const address = typed.replace(INSIDE_A_GITHUB_REPOSITORY, "$1"), [, owner, repository] = REPOSITORY.exec(address) ?? [];
  if (repository && !isForFolder) {
    const into = inside?.path;
    const row: Row = {
      key: "clone", icon: icon.github, name: t("projects.cloneHere", { name: `${owner}/${repository}` }), path: into ? joined(into, repository) : `~/${repository}`,
      adds: { what: { address, ...(into ? { into } : {}) }, deviceId }, clones: true,
    };
    return result([{ rows: [row] }]);
  }
  const matching = (rows: Row[]) => rows.filter(({ name }) => holds(name, typed));
  const deeper = (...more: Level[]) => [...levels, ...more];

  if (inside) {
    const listed = searchesHome ? lastFound : folders.value?.folders;
    if (!listed || (searchesHome && found.failed)) return result(null);
    const rows = listed.map(({ name, path }): Row => ({ key: path, icon: icon.folder, name, ...(searchesHome ? { path } : {}), opens: deeper(...foldersBetween(inside.path, path)) }));
    const add: Row = { key: "add", ...(isForFolder ? { icon: icon.folder, name: t("projects.useThisFolder") } : { icon: icon.add, name: t("projects.addThisFolder") }), path: inside.path, adds: { what: { path: inside.path }, deviceId } };
    return result([
      { label: isForFolder ? undefined : t("projects.group.add"), rows: at.at === "folder" && !typed ? [add] : [] },
      { label: t("projects.group.folders"), counts: true, rows: searchesHome ? rows : matching(rows) },
    ]);
  }
  if (at.at === "github") {
    const listed = repositories.value?.repositories;
    return result(listed ? [{ label: t("projects.group.repositories"), counts: true, rows: matching(listed.map(({ name, address }) => ({
      key: address, icon: icon.github, name, path: `~/${name.split("/").at(-1)!}`, adds: { what: { address }, deviceId }, clones: true as const,
    }))) }] : null);
  }
  const deviceName = (id: string) => devices.find((device) => device.id === id)?.name;
  const recentRows = recent.value?.recent?.map((one): Row => ({
    key: `recent:${one.deviceId}:${one.path}`, icon: icon.folder, name: one.name, adds: { what: { path: one.path }, deviceId: one.deviceId },
    ...(isOnlyDevice ? { path: one.path } : { end: deviceName(one.deviceId) }),
  })) ?? [];
  const recentGroup: Group = { label: t("projects.group.recent"), rows: matching(recentRows) };
  if (showsLocations) {
    const known = places.value?.places;
    if (!known || (at.at === "start" && !recent.value && !recent.failed)) return result(null);
    const home: Row = { key: "home", icon: icon.home, name: t("projects.home"), opens: deeper({ at: "place", path: known.home, name: t("projects.home"), isHome: true }) };
    const drives = known.drives.map((path): Row => {
      const name = path === "/" ? path : path.replace(/[\\/]+$/, "").split("/").at(-1)!;
      return { key: path, icon: icon.drive, name, opens: deeper({ at: "place", path, name, isHome: false }) };
    });
    const github: Row[] = known.github && !isForFolder ? [{ key: "github", icon: icon.github, name: "GitHub", end: t("projects.yourRepositories"), opens: deeper({ at: "github", name: "GitHub" }) }] : [];
    return result([recentGroup, { label: t("projects.group.locations"), rows: matching([home, ...drives, ...github]) }]);
  }
  if (!recent.value && !recent.failed) return result(null);
  return result([recentGroup, { label: t("projects.group.devices"), rows: matching(devices.map((device) => ({
    key: device.id, icon: deviceIcon(device), name: device.name, ...(device.online ? {} : { end: t("settings.devices.offline"), disabled: true }), opens: deeper({ at: "device", id: device.id, name: device.name }),
  }))) }]);
}

function Levels({ at, levels, devices, deviceId, isOnlyDevice, choose, goTo, onDone }: {
  at: Level; levels: readonly Level[]; devices: readonly WireDevice[]; deviceId: string; isOnlyDevice: boolean; choose: ChooseFolder | undefined;
  goTo(levels: readonly Level[]): void; onDone(known?: { id: string; name: string }): void;
}) {
  const isPhone = useMediaQuery(NARROW_WINDOW);
  const saves = useProjectSaves();
  const [query, setQuery] = useState("");
  const [moved, setMoved] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const typed = query.trim();
  const { groups, isBehindTyping, failed, askAgain } = useRowsOf({ at, levels, devices, deviceId, isOnlyDevice, isForFolder: choose !== undefined, typed });
  const rows = groups?.flatMap((group) => group.rows) ?? [];
  const marked = isPhone ? undefined : rows.find((row) => row.key === moved && !row.disabled) ?? rows.find((row) => !row.disabled);

  const isOpen = useRef(true);
  useEffect(() => {
    isOpen.current = true;
    return () => { isOpen.current = false; };
  }, []);

  const pick = async (key: string) => {
    const row = rows.find((one) => one.key === key);
    if (!row || row.disabled || adding) return;
    if (!row.adds) return goTo(row.opens!);
    const { what, deviceId: on } = row.adds;
    setAdding(key);
    setProblem(null);
    try {
      if (choose && "path" in what) {
        await choose({ deviceId: on, path: what.path });
        if (isOpen.current) onDone();
        return;
      }
      const { project, isNew } = await saves.add(what, on);
      if (isOpen.current) onDone(isNew ? undefined : project);
    } catch (error) {
      if (!isOpen.current) return say(friendlyError(error), { tone: "error" });
      setProblem(friendlyError(error));
      setAdding(null);
    }
  };
  const change = (next: string) => { setQuery(next); setMoved(null); setProblem(null); };
  const hasLevelAbove = levels.length > 1;
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (imeComposing(event.nativeEvent)) return event.stopPropagation();
    const leaves = (event.key === "Escape" && (query !== "" || hasLevelAbove)) || (event.key === "Backspace" && query === "" && hasLevelAbove);
    if (isBehindTyping && event.key === "Enter") {
      event.preventDefault();
      return event.stopPropagation();
    }
    if (isPhone && event.key === "Enter") event.currentTarget.blur();
    if (!leaves) return;
    event.preventDefault();
    event.stopPropagation();
    if (query) change("");
    else goTo(levels.slice(0, -1));
  };
  const chips = levels.flatMap((level, index): SearchStep[] => {
    if (level.at === "start" || index === 0) return [];
    const above = levels[index - 1]!;
    return [{ name: level.name, label: above.at === "start" ? t(isOnlyDevice ? "projects.backToLocations" : "projects.backToDevices", { name: level.name }) : t("projects.backTo", { name: level.name, place: above.name }), onLeave: () => goTo(levels.slice(0, index)) }];
  });
  const searches = at.at === "start" && !isOnlyDevice ? "projects.search.devices" : at.at === "start" || at.at === "device" ? "projects.search.locations" : at.at === "github" ? "projects.search.repositories" : "projects.search.folders";
  const enter = marked && t(marked.clones ? "projects.enter.clone" : !marked.adds ? "projects.enter.open" : choose ? "projects.useThisFolder" : "projects.add");
  return (
    <div data-settings-block="add-project" data-fills-page="" className="flex min-h-0 flex-1 flex-col sm:overflow-hidden sm:rounded-(--group-radius,14px) sm:bg-(--group-fill,var(--color-composer))">
      <SearchList query={query} onQueryChange={change} marked={marked?.key ?? null} onMark={setMoved} onPick={(key) => void pick(key)} onEscape={() => change("")}>
        <SearchListBar label={t(searches)} steps={chips} autoFocus={!isPhone} onKeyDown={onKeyDown} />
        {(problem ?? (failed && friendlyError(failed))) && (
          <div role="alert" className="flex shrink-0 items-center justify-between gap-3 px-3.5 pt-2.5 text-label text-danger max-sm:pe-0">
            <span className="min-w-0 wrap-anywhere">{problem ?? friendlyError(failed)}</span>
            {!problem && <Button size="row" onClick={() => void askAgain()}>{t("common.tryAgain")}</Button>}
          </div>
        )}
        {groups && rows.length === 0 && <div role="status" className="flex flex-1 items-center justify-center p-6 text-label text-ink-secondary">{t(typed ? "chat.find.noResults" : at.at === "github" ? "projects.noRepositories" : "projects.nothingHere")}</div>}
        {rows.length > 0 ? (
          <SearchListGroups label={t(choose ? "projects.chooseFolder" : "projects.add")}>
            {groups!.map(({ label, counts, rows: shown }, index) => {
              const drawn = shown.map((row) => (
                <SearchListDenseRow key={row.key} value={row.key} icon={adding === row.key ? <Spinner size="note" /> : row.icon} title={<Marked text={row.name} words={row.clones ? "" : typed} />}
                  where={row.path ? { short: briefPath(row.path), whole: row.path } : undefined} end={row.end} opens={!row.adds} disabled={row.disabled || (adding !== null && adding !== row.key)} />
              ));
              return <SearchListGroup key={index} label={label} count={counts ? shown.length : undefined}>{drawn}</SearchListGroup>;
            })}
          </SearchListGroups>
        ) : <div className="flex flex-1 items-center justify-center p-6">{!groups && !failed && <span className="inline-flex text-ink-tertiary transition-opacity delay-300 starting:opacity-0"><Spinner size="icon" /></span>}</div>}
        <SearchListKeys enter={enter} escape={t(query ? "projects.escape.clear" : hasLevelAbove ? "common.back" : "projects.escape.close")} />
      </SearchList>
    </div>
  );
}
