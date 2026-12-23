import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { AnimatePresence } from "motion/react";

import { cn } from "@/lib/cn";
import { apiOf } from "@/lib/device-api";
import { listOf } from "@/lib/event-of";
import { t } from "@/lib/i18n";
import { useStore, type api, type Bot } from "@/state/store";
import { projectSwitchedOn, switchSet, type AppSkillList, type AppSkillWire, type ImportableSkill } from "../../../../../packages/shared/app-skills";
import { ChevronRight } from "../../icons";
import { Card, NavRow, NoteRow, pillCls, rowCls, RowText, SwitchRow, useSubPage } from "../ListRows";
import { OfflineText } from "../OfflineDevice";
import { ArtState } from "../ui/Art";
import { rowPrimaryCls } from "../ui/GrokDialog";
import { SelectPill } from "../ui/SelectPill";
import { AddSkillLink, ImportSkills } from "./ImportSkills";
import { BotFace, Description, LoadFailed, matchesSearch, NoMatches, SaveFailed, SearchSkills } from "./parts";
import { ReadSkill, SkillPage } from "./SkillPage";
import { skillAppName, switchesLocked, switchKey, switchLocked, useSkillSaves, useSkillsRead, type Read, type SkillSaves } from "./use-skills";

const ALL = "all";
const FACES_MAX = 4;

/** What the pane's pages share: one list of skills, the bots that use it, and how either is changed. */
export interface SkillsView {
  skills: readonly AppSkillWire[];
  bots: readonly Bot[];
  /** Asks the device that keeps this list. */
  request: typeof api;
  /** That device, when it is another one. */
  deviceId?: string;
  saves: SkillSaves;
}

/** Settings > Skills: the app's list, as every bot has it or as one bot does. */
export function SkillsPane({ botId, onPickBot }: { botId: string | undefined; onPickBot: (botId: string | undefined) => void }) {
  const { at } = useSubPage();
  const { state } = useStore();
  const [query, setQuery] = useState("");
  const everyone = state.bots.filter((bot) => !bot.hidden && !bot.movedTo);
  const bot = everyone.find((one) => one.id === botId);
  const here = useSkillsRead<AppSkillList>("/api/app-skills");
  const deviceId = here.value && !here.value.shared ? bot?.device?.id : undefined;
  const there = useSkillsRead<AppSkillList>(deviceId && "/api/app-skills", deviceId);
  const list = deviceId ? there : here;
  const found = useSkillsRead<{ skills: ImportableSkill[] }>("/api/app-skills/import", deviceId);
  const request = apiOf(deviceId ?? "");
  const saves = useSkillSaves(request, list.reload, at);

  if (!list.value) return list.failed && <LoadFailed reload={list.reload} />;
  const { skills, shared } = list.value;
  const view: SkillsView = { skills, bots: everyone.filter((one) => shared || one.device?.id === deviceId), request, deviceId, saves };
  if (at === "import") return <ImportSkills found={found} request={request} />;
  const [page, id] = at?.split(":") ?? [], skill = skills.find((one) => one.id === id);
  if (page && !skill) return <Card><NoteRow>{t("appSkills.gone")}</NoteRow></Card>;
  if (page === "read") return <ReadSkill skill={skill!} view={view} />;
  if (page === "skill") return <SkillPage skill={skill!} view={view} />;
  return <SkillsList view={view} everyone={everyone} bot={bot} found={found} query={query} onQuery={setQuery} onPickBot={onPickBot} />;
}

const urgency = (skill: AppSkillWire) => (skill.update ? 0 : skill.waiting === "read" ? 1 : 2);

function SkillsList({ view, everyone, bot, found, query, onQuery, onPickBot }: {
  view: SkillsView;
  everyone: readonly Bot[];
  bot: Bot | undefined;
  found: Read<{ skills: ImportableSkill[] }>;
  query: string;
  onQuery: (query: string) => void;
  onPickBot: (botId: string | undefined) => void;
}) {
  const { open } = useSubPage();
  const [adding, setAdding] = useState(false);
  const project = useSkillsRead<{ skills: ProjectSkill[] }>(bot && `/api/bots/${bot.id}/skills`).value?.skills.filter((skill) => skill.project) ?? [];
  const goImport = () => open("import", t("appSkills.import.title"));
  const apps = [...new Set(found.value?.skills.map((skill) => skillAppName(skill.app)))];
  const link = <AnimatePresence>{adding && <AddSkillLink key="link" request={view.request} onClose={() => setAdding(false)} />}</AnimatePresence>;

  if (!view.skills.length && !project.length) {
    return (
      <Card>
        <ArtState data-art-state="skills" art="cap" title={t("appSkills.none.title")} className="py-6" action={<>
          {apps.length > 0 && <button type="button" className={rowPrimaryCls} onClick={goImport}>{t("appSkills.import.row")}</button>}
          <button type="button" className={apps.length ? pillCls : rowPrimaryCls} onClick={() => setAdding(true)}>{t("appSkills.link.row")}</button>
        </>}>{t(apps.length ? "appSkills.none.import" : "appSkills.none.link")}</ArtState>
        {link}
      </Card>
    );
  }

  const matches = matchesSearch(query);
  const skills = view.skills.filter(matches).sort((a, b) => urgency(a) - urgency(b)), own = project.filter(matches);
  return (
    <>
      <Card>
        <NavRow title={t("appSkills.import.row")} value={apps.join(", ")} onClick={goImport} />
        <NavRow title={t("appSkills.link.row")} onClick={() => setAdding(true)} />
        {link}
      </Card>
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <SearchSkills value={query} onChange={onQuery} />
          <SelectPill aria-label={t("appSkills.whose")} value={bot?.id ?? ALL} onChange={(id) => onPickBot(id === ALL ? undefined : id)}
            options={[{ value: ALL, label: t("appSkills.allBots") }, ...everyone.map((one) => ({ value: one.id, label: one.name }))]} />
        </div>
        {skills.length + own.length === 0 ? <NoMatches query={query} onClear={() => onQuery("")} />
          : bot ? <OneBot bot={bot} skills={skills} project={own} saves={view.saves} />
          : (
            <Card footnote={t("appSkills.madeByBots")}>
              {skills.map((skill) => <SkillRow key={skill.id} skill={skill} view={view} />)}
            </Card>
          )}
      </div>
    </>
  );
}

function SkillRow({ skill, view }: { skill: AppSkillWire; view: SkillsView }) {
  const { open } = useSubPage();
  const id = useId();
  return (
    <>
      <div data-panel-row={`skill:${skill.name}`} className={cn(rowCls, "relative hover:bg-ink/[0.035] has-[[data-row-open]:focus-visible]:outline-2 has-[[data-row-open]:focus-visible]:-outline-offset-2 has-[[data-row-open]:focus-visible]:outline-focus")}>
        <button type="button" data-row-open="" aria-labelledby={`${id}-name ${id}-bots`} onClick={() => open(`skill:${skill.id}`, skill.name)}
          className="min-w-0 flex-1 cursor-pointer text-left outline-none after:absolute after:inset-0 after:rounded-lg after:content-['']">
          <RowText titleId={`${id}-name`} title={skill.name} hint={<Description of={skill} />} />
        </button>
        <SkillAction skill={skill} saves={view.saves} />
        <span id={`${id}-bots`} className="shrink-0 text-[13px] leading-[18px] text-ink-secondary"><UsedBy skill={skill} bots={view.bots} /></span>
        <ChevronRight size={14} aria-hidden="true" className="-mr-0.5 shrink-0 text-ink-tertiary rtl:-scale-x-100" />
      </div>
      <SaveFailed saves={view.saves} of={skill.id} />
    </>
  );
}

function UsedBy({ skill, bots }: { skill: AppSkillWire; bots: readonly Bot[] }): ReactNode {
  if (skill.everyBot) return t("appSkills.everyBot");
  const users = bots.filter((bot) => switchSet(bot, skill));
  if (!users.length) return t("appSkills.off");
  const names = listOf(users.map((bot) => bot.name));
  return (
    <span role="img" aria-label={names} title={names} className="relative flex items-center gap-1">
      {users.slice(0, FACES_MAX).map((bot) => <BotFace key={bot.id} bot={bot} />)}
      {users.length > FACES_MAX && <span className="ms-0.5 tabular-nums">+{users.length - FACES_MAX}</span>}
    </span>
  );
}

/** The one thing a skill asks for: that a person reads it, or takes its original's newer text. */
export function SkillAction({ skill, saves }: { skill: AppSkillWire; saves: SkillSaves }) {
  const { open } = useSubPage();
  const { name } = skill;
  if (skill.waiting === "read") return <button type="button" aria-label={t("appSkills.readNamed", { name })} className={cn(pillCls, "relative shrink-0")} onClick={() => open(`read:${skill.id}`, name)}>{t("appSkills.read")}</button>;
  if (!skill.update) return null;
  const busy = saves.busy(skill.id);
  return <button type="button" aria-label={t("appSkills.updateNamed", { name })} aria-busy={busy || undefined} disabled={busy} className={cn(pillCls, "relative shrink-0")} onClick={() => void saves.update(skill)}>{t("appSkills.update")}</button>;
}

/** A skill of the folder a bot works in: it is not in the app's list. */
interface ProjectSkill { name: string; description: string; project?: true }

function useFocusKeptAcrossCards() {
  const area = useRef<HTMLDivElement>(null), flipped = useRef<string>(undefined);
  useEffect(() => {
    if (!flipped.current || document.activeElement !== document.body) return;
    area.current?.querySelector<HTMLElement>(`[data-panel-row="skill:${flipped.current}"] [role="switch"]`)?.focus({ preventScroll: true });
    flipped.current = undefined;
  });
  return { area, flipped };
}

function OneBot({ bot, skills, project, saves }: { bot: Bot; skills: readonly AppSkillWire[]; project: readonly ProjectSkill[]; saves: SkillSaves }) {
  const { area, flipped } = useFocusKeptAcrossCards();
  const rows = [
    ...skills.map((skill) => ({ key: skill.id, on: switchSet(bot, skill), row: (
      <SwitchRow data-panel-row={`skill:${skill.name}`} title={skill.name} hint={<Description of={skill} />} label={skill.name} checked={switchSet(bot, skill)}
        disabled={switchLocked(bot, skill) || saves.busy(switchKey(bot, skill.id))}
        onChange={() => { flipped.current = skill.name; void saves.setForBot(bot, skill, !switchSet(bot, skill)); }}
        extra={<SkillAction skill={skill} saves={saves} />} />
    ) })),
    ...project.map((skill) => ({ key: skill.name, on: projectSwitchedOn(bot, skill.name), row: (
      <SwitchRow data-panel-row={`skill:${skill.name}`} title={skill.name} hint={<Description of={skill} />} label={skill.name} checked={projectSwitchedOn(bot, skill.name)}
        disabled={switchesLocked(bot) || saves.busy(switchKey(bot, skill.name))}
        onChange={() => { flipped.current = skill.name; void saves.setProjectSkill(bot, skill.name, !projectSwitchedOn(bot, skill.name)); }}
        extra={<span className="shrink-0 text-[13px] leading-[18px] text-ink-secondary">{t("appSkills.fromProject")}</span>} />
    ) })),
  ];
  const on = rows.filter((row) => row.on), off = rows.filter((row) => !row.on), only = t("appSkills.onlyFor", { name: bot.name });
  const drawn = (group: typeof rows) => group.map(({ key, row }) => <Fragment key={key}>{row}<SaveFailed saves={saves} of={key} /><SaveFailed saves={saves} of={switchKey(bot, key)} /></Fragment>);
  return (
    <div ref={area} className="contents">
      {bot.deviceOffline && <OfflineText name={bot.name} device={bot.device?.name ?? ""} />}
      {on.length > 0 && <Card footnote={!off.length && only}>{drawn(on)}</Card>}
      {off.length > 0 && <Card label={t("appSkills.off")} footnote={only} className={on.length ? "mt-3.5" : undefined}>{drawn(off)}</Card>}
    </div>
  );
}
