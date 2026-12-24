import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence } from "motion/react";

import { cn } from "@/lib/cn";
import { apiOf } from "@/lib/device-api";
import { listOf } from "@/lib/event-of";
import { t } from "@/lib/i18n";
import { usePhoneLayout } from "@/lib/use-media-query";
import { useStore, type api, type Bot } from "@/state/store";
import { projectSwitchedOn, switchIsOn, type AppSkillWire, type ImportableSkill } from "../../../../../packages/shared/app-skills";
import { THREADS_USE } from "../../../../../packages/shared/wire";
import { Card, NavRow, NoteRow, OpenRow, pillCls, SelectRow, SwitchRow, useSubPage } from "../ListRows";
import { OfflineText } from "../OfflineDevice";
import { EmptyNote } from "../ui/TakoPicture";
import { rowPrimaryCls } from "../ui/GrokDialog";
import { SearchField } from "../ui/SearchField";
import { SelectPill } from "../ui/SelectPill";
import { SteadyLabel } from "../ui/SteadyLabel";
import { AddSkillLink, ImportSkills } from "./ImportSkills";
import { BotFace, Description, LoadFailed, matchesSearch, NoMatches, SaveFailed, SkillHint } from "./parts";
import { ReadSkill, SkillPage } from "./SkillPage";
import { skillAppName, switchesLocked, switchKey, switchLocked, useKeptPlaces, useSkillList, useSkillSaves, useSkillsRead, type Place, type SkillSaves } from "./use-skills";

const ALL = "all";
const FACES = { computer: { most: 4, whenMore: 4 }, phone: { most: 3, whenMore: 2 } };

interface ProjectSkill { name: string; description: string; project?: true }

export interface SkillsView {
  skills: readonly AppSkillWire[];
  bots: readonly Bot[];
  request: typeof api;
  deviceId?: string;
  saves: SkillSaves;
}

export function SkillsPane({ botId, onPickBot }: { botId: string | undefined; onPickBot: (botId: string | undefined) => void }) {
  const { at, open } = useSubPage();
  const { state } = useStore();
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const everyone = state.bots.filter((bot) => !bot.hidden && !bot.movedTo);
  const bot = everyone.find((one) => one.id === botId);
  const here = useSkillList();
  const deviceId = here.value && !here.value.shared ? bot?.device?.id : undefined;
  const there = useSkillList(deviceId, Boolean(deviceId));
  const list = deviceId ? there : here;
  const ofBot = useSkillsRead<{ skills: ProjectSkill[] }>(bot && `/api/bots/${bot.id}/skills`);
  const found = useSkillsRead<{ skills: ImportableSkill[] }>("/api/app-skills/import", { deviceId });
  const request = apiOf(deviceId ?? "");
  const saves = useSkillSaves(request, list.reload, at);

  const project = ofBot.value?.skills.filter((skill) => skill.project) ?? [];
  const projectKnown = !bot || ofBot.value || ofBot.failed;
  const places = useKeptPlaces(bot?.id ?? ALL, [...list.value?.skills ?? []].sort((a, b) => urgency(a) - urgency(b))
    .map((skill) => ({ id: skill.id, on: Boolean(bot && switchIsOn(bot, skill)), needsButton: Boolean(skill.update) || skill.waiting === "read" })));

  if (!here.value) return here.failed && <LoadFailed reload={here.reload} />;
  const { skills, shared } = list.value ?? { skills: [], shared: here.value.shared };
  const view: SkillsView = { skills, bots: everyone.filter((one) => shared || one.device?.id === deviceId), request, deviceId, saves };
  if (at === "import") return <ImportSkills found={found} request={request} />;
  const [page, id] = at?.split(":") ?? [], skill = skills.find((one) => one.id === id);
  if (page && !skill) return <Card><NoteRow>{t("appSkills.gone")}</NoteRow></Card>;
  if (page === "read") return <ReadSkill skill={skill!} view={view} />;
  if (page === "skill") return <SkillPage skill={skill!} view={view} />;

  const goImport = () => open("import", t("appSkills.import.title"));
  const apps = [...new Set(found.value?.skills.map((one) => skillAppName(one.app)))];
  const link = <AnimatePresence>{adding && <AddSkillLink key="link" request={request} onClose={() => setAdding(false)} />}</AnimatePresence>;
  if (!deviceId && !skills.length && !project.length) {
    return list.value && projectKnown && (found.value || found.failed) && (<>
      <Card>
        <EmptyNote tako={{ look: "book" }} title={t("appSkills.none.title")} className="py-6" action={<>
          {apps.length > 0 && <button type="button" className={rowPrimaryCls} onClick={goImport}>{t("appSkills.import.row")}</button>}
          <button type="button" className={apps.length ? pillCls : rowPrimaryCls} onClick={() => setAdding(true)}>{t("appSkills.link.row")}</button>
        </>}>{t(apps.length ? "appSkills.none.import" : "appSkills.none.link")}</EmptyNote>
        {link}
      </Card>
      {bot && <Card><ThreadsUseRow bot={bot} saves={saves} /></Card>}
    </>);
  }

  const matches = matchesSearch(query);
  const rows = places.flatMap((place): Row[] => { const skill = skills.find((one) => one.id === place.id); return skill && matches(skill) ? [{ ...place, skill }] : []; });
  const projectRows = project.filter(matches);
  return (
    <>
      <Card>
        <NavRow title={t("appSkills.import.row")} value={apps.length > 0 && <span className="touch:hidden">{apps.join(", ")}</span>} onClick={goImport} />
        <NavRow title={t("appSkills.link.row")} onClick={() => setAdding(true)} />
        {link}
        <ThreadsUseRow bot={bot} saves={saves} />
      </Card>
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <SearchField value={query} onChange={setQuery} label={t("appSkills.search")} className="flex-1" />
          <SelectPill className="h-8! max-sm:h-10!" aria-label={t("appSkills.whose")} value={bot?.id ?? ALL} onChange={(picked) => onPickBot(picked === ALL ? undefined : picked)}
            options={[{ value: ALL, label: t("appSkills.allBots") }, ...everyone.map((one) => ({ value: one.id, label: one.name }))]} />
        </div>
        {!list.value ? list.failed && <LoadFailed reload={list.reload} />
          : !rows.length && !projectRows.length ? projectKnown && (query ? <NoMatches query={query} onClear={() => setQuery("")} /> : <Card><NoteRow>{t("appSkills.none.title")}</NoteRow></Card>)
          : bot ? <OneBot bot={bot} rows={rows} project={projectRows} saves={saves} />
          : (
            <Card footnote={t("appSkills.madeByBots")}>
              {rows.map(({ id, skill, button }) => <SkillRow key={id} skill={skill} button={button} view={view} />)}
            </Card>
          )}
      </div>
    </>
  );
}

const THREADS_USE_WORDS = { engine: "appSkills.threads.engine", bot: "appSkills.threads.bot" } as const;

function ThreadsUseRow({ bot, saves }: { bot: Bot | undefined; saves: SkillSaves }) {
  const title = t("appSkills.threads.title"), hint = <span className="line-clamp-1">{bot ? t("appSkills.threads.hint", { name: bot.name }) : t("appSkills.threads.pick")}</span>;
  if (!bot) return <OpenRow title={title} hint={hint} />;
  const key = switchKey(bot, "threadsUse");
  return (
    <>
      <SelectRow title={title} hint={hint} value={bot.threadsUse ?? "engine"} disabled={switchesLocked(bot) || saves.busy(key)}
        options={THREADS_USE.map((value) => ({ value, label: t(THREADS_USE_WORDS[value]) }))} onChange={(value) => void saves.setThreadsUse(bot, value)} />
      <SaveFailed saves={saves} of={key} />
    </>
  );
}

interface Row extends Place { skill: AppSkillWire }

const urgency = (skill: AppSkillWire) => (skill.update ? 0 : skill.waiting === "read" ? 1 : 2);

function SkillName({ name, button }: { name: string; button: Place["button"] }) {
  const text = useRef<HTMLSpanElement>(null), linesBefore = useRef<number>(undefined);
  const lines = button === "came later" ? linesBefore.current : undefined;
  useLayoutEffect(() => { if (button !== "came later") linesBefore.current = text.current!.getClientRects().length; });
  return <span ref={text} className={cn("[overflow-wrap:anywhere]", lines && "line-clamp-1")} style={lines ? { WebkitLineClamp: lines, minHeight: `${lines}lh` } : undefined}>{name}</span>;
}

function SkillRow({ skill, button, view }: Pick<Row, "skill" | "button"> & { view: SkillsView }) {
  const { open } = useSubPage();
  const buttonInstead = button === "came later" && Boolean(skill.update || skill.waiting === "read" || view.saves.done(skill));
  return (
    <>
      <OpenRow data-panel-row={`skill:${skill.name}`} title={<SkillName name={skill.name} button={button} />} hint={<SkillHint of={skill} />} value={!buttonInstead && <UsedBy skill={skill} bots={view.bots} />} onOpen={() => open(`skill:${skill.id}`, skill.name)}>
        {(button === "own place" || buttonInstead) && <SkillAction skill={skill} saves={view.saves} />}
      </OpenRow>
      <SaveFailed saves={view.saves} of={skill.id} />
    </>
  );
}

function UsedBy({ skill, bots }: { skill: AppSkillWire; bots: readonly Bot[] }): ReactNode {
  const { most, whenMore } = FACES[usePhoneLayout() ? "phone" : "computer"];
  if (skill.everyBot) return t("appSkills.everyBot");
  const users = bots.filter((bot) => switchIsOn(bot, skill));
  if (!users.length) return t("appSkills.off");
  const names = listOf(users.map((bot) => bot.name));
  const shown = users.length > most ? whenMore : users.length;
  return (
    <span role="img" aria-label={names} title={names} className="relative flex items-center gap-1">
      {users.slice(0, shown).map((bot) => <BotFace key={bot.id} bot={bot} size={20} />)}
      {users.length > shown && <span className="ms-0.5 tabular-nums">+{users.length - shown}</span>}
    </span>
  );
}

const ACTION_WORDS = { update: "appSkills.update", updated: "appSkills.updated", review: "appSkills.review", reviewed: "appSkills.reviewed" } as const;
const ActionWord = ({ shown }: { shown: keyof typeof ACTION_WORDS | undefined }) => <SteadyLabel words={Object.values(ACTION_WORDS).map((key) => t(key))}>{shown && t(ACTION_WORDS[shown])}</SteadyLabel>;

function SkillAction({ skill, saves }: { skill: AppSkillWire; saves: SkillSaves }) {
  const { open } = useSubPage();
  const { name } = skill;
  if (skill.waiting !== "read") return <UpdateButton skill={skill} saves={saves} />;
  return <button type="button" aria-label={t("appSkills.reviewNamed", { name })} className={pillCls} onClick={() => open(`read:${skill.id}`, name)}><ActionWord shown="review" /></button>;
}

export function UpdateButton({ skill, saves }: { skill: AppSkillWire; saves: SkillSaves }) {
  if (!skill.update) return <span role="status" className={cn(pillCls, "cursor-default bg-transparent text-ink-secondary")}><ActionWord shown={saves.done(skill)} /></span>;
  const busy = saves.busy(skill.id);
  return <button type="button" aria-label={t("appSkills.updateNamed", { name: skill.name })} aria-busy={busy || undefined} disabled={busy} className={pillCls} onClick={() => void saves.update(skill)}><ActionWord shown="update" /></button>;
}

function OneBot({ bot, rows, project, saves }: { bot: Bot; rows: readonly Row[]; project: readonly ProjectSkill[]; saves: SkillSaves }) {
  const only = t("appSkills.onlyFor", { name: bot.name });
  const drawn = (group: readonly Row[]) => group.map(({ id, skill, button }) => <SkillSwitch key={id} bot={bot} skill={skill} button={button} saves={saves} />);
  const on = rows.filter((row) => row.on), off = rows.filter((row) => !row.on);
  return (
    <>
      {bot.deviceOffline && <OfflineText name={bot.name} device={bot.device?.name ?? ""} />}
      {on.length > 0 && <Card footnote={!off.length && only}>{drawn(on)}</Card>}
      {off.length > 0 && <Card label={t("appSkills.off")} footnote={only} className={on.length ? "mt-3.5" : undefined}>{drawn(off)}</Card>}
      {project.length > 0 && (
        <Card label={t("appSkills.fromProject")} footnote={!rows.length && only} className={rows.length ? "mt-3.5" : undefined}>
          {project.map((skill) => <ProjectSkillSwitch key={skill.name} bot={bot} skill={skill} saves={saves} />)}
        </Card>
      )}
    </>
  );
}

function SkillSwitch({ bot, skill, button, saves }: Pick<Row, "skill" | "button"> & { bot: Bot; saves: SkillSaves }) {
  const on = switchIsOn(bot, skill), key = switchKey(bot, skill.id);
  return (
    <>
      <SwitchRow data-panel-row={`skill:${skill.name}`} title={<SkillName name={skill.name} button={button} />} label={skill.name} hint={<SkillHint of={skill} />} checked={on} disabled={switchLocked(bot, skill) || saves.busy(key)}
        onChange={() => void saves.setForBot(bot, skill, !on)} extra={button && <SkillAction skill={skill} saves={saves} />} />
      <SaveFailed saves={saves} of={skill.id} />
      <SaveFailed saves={saves} of={key} />
    </>
  );
}

function ProjectSkillSwitch({ bot, skill, saves }: { bot: Bot; skill: ProjectSkill; saves: SkillSaves }) {
  const on = projectSwitchedOn(bot, skill.name), key = switchKey(bot, skill.name);
  return (
    <>
      <SwitchRow data-panel-row={`skill:${skill.name}`} title={skill.name} hint={<Description of={skill} />} checked={on} disabled={switchesLocked(bot) || saves.busy(key)}
        onChange={() => void saves.setProjectSkill(bot, skill.name, !on)} />
      <SaveFailed saves={saves} of={key} />
    </>
  );
}
