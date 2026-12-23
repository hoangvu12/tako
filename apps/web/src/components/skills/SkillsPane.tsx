import { useId, useState, type ReactNode } from "react";
import { AnimatePresence } from "motion/react";

import { cn } from "@/lib/cn";
import { apiOf } from "@/lib/device-api";
import { listOf } from "@/lib/event-of";
import { t } from "@/lib/i18n";
import { useStore, type api, type Bot } from "@/state/store";
import { projectSwitchedOn, switchIsOn, type AppSkillList, type AppSkillWire, type ImportableSkill } from "../../../../../packages/shared/app-skills";
import { ChevronRight } from "../../icons";
import { Card, NavRow, NoteRow, pillCls, rowCls, RowText, SwitchRow, useSubPage } from "../ListRows";
import { OfflineText } from "../OfflineDevice";
import { ArtState } from "../ui/Art";
import { rowPrimaryCls } from "../ui/GrokDialog";
import { SelectPill } from "../ui/SelectPill";
import { AddSkillLink, ImportSkills } from "./ImportSkills";
import { BotFace, Description, LoadFailed, matchesSearch, NoMatches, SameWidth, SaveFailed, SearchSkills, SkillHint } from "./parts";
import { ReadSkill, SkillPage } from "./SkillPage";
import { skillAppName, switchesLocked, switchKey, switchLocked, useKeptPlaces, useSkillSaves, useSkillsRead, type Place, type SkillSaves } from "./use-skills";

const ALL = "all";
const FACES_MAX = 4;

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
  const here = useSkillsRead<AppSkillList>("/api/app-skills");
  const deviceId = here.value && !here.value.shared ? bot?.device?.id : undefined;
  const there = useSkillsRead<AppSkillList>(deviceId && "/api/app-skills", deviceId);
  const list = deviceId ? there : here;
  const found = useSkillsRead<{ skills: ImportableSkill[] }>("/api/app-skills/import", deviceId);
  const ofBot = useSkillsRead<{ skills: ProjectSkill[] }>(bot && `/api/bots/${bot.id}/skills`);
  const request = apiOf(deviceId ?? "");
  const saves = useSkillSaves(request, list.reload, at);

  const project = ofBot.value?.skills.filter((skill) => skill.project) ?? [];
  const ready = list.value && (!bot || ofBot.value || ofBot.failed) ? list.value : undefined;
  const places = useKeptPlaces(bot?.id ?? ALL, ready ? [
    ...[...ready.skills].sort((a, b) => urgency(a) - urgency(b)).map((skill) => ({ id: skill.id, on: Boolean(bot && switchIsOn(bot, skill)), hasButton: Boolean(skill.update) || skill.waiting === "read" })),
    ...project.map(({ name }) => ({ id: projectRow(name), on: Boolean(bot && projectSwitchedOn(bot, name)), hasButton: false })),
  ] : []);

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
    return ready && (found.value || found.failed) && (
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
  const rows = places.map((place): Row => ({ ...place, skill: skills.find((one) => one.id === place.id), own: project.find((one) => projectRow(one.name) === place.id) }))
    .filter(({ skill, own }) => (skill && matches(skill)) || (own && matches(own)));
  return (
    <>
      <Card>
        <NavRow title={t("appSkills.import.row")} value={apps.length > 0 && <span className="touch:hidden">{apps.join(", ")}</span>} onClick={goImport} />
        <NavRow title={t("appSkills.link.row")} onClick={() => setAdding(true)} />
        {link}
      </Card>
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <SearchSkills value={query} onChange={setQuery} />
          <SelectPill aria-label={t("appSkills.whose")} value={bot?.id ?? ALL} onChange={(picked) => onPickBot(picked === ALL ? undefined : picked)}
            options={[{ value: ALL, label: t("appSkills.allBots") }, ...everyone.map((one) => ({ value: one.id, label: one.name }))]} />
        </div>
        {!ready ? list.failed && <LoadFailed reload={list.reload} />
          : !rows.length && !query ? <Card><NoteRow>{t("appSkills.none.title")}</NoteRow></Card>
          : !rows.length ? <NoMatches query={query} onClear={() => setQuery("")} />
          : bot ? <OneBot bot={bot} rows={rows} saves={saves} />
          : (
            <Card footnote={t("appSkills.madeByBots")}>
              {rows.map(({ id, skill, hasButton }) => skill && <SkillRow key={id} skill={skill} hasButton={hasButton} view={view} />)}
            </Card>
          )}
      </div>
    </>
  );
}

interface Row extends Place { skill: AppSkillWire | undefined; own: ProjectSkill | undefined }

const urgency = (skill: AppSkillWire) => (skill.update ? 0 : skill.waiting === "read" ? 1 : 2);
const projectRow = (name: string) => `project ${name}`;

function SkillRow({ skill, hasButton, view }: { skill: AppSkillWire; hasButton: boolean; view: SkillsView }) {
  const { open } = useSubPage();
  const id = useId();
  return (
    <>
      <div data-panel-row={`skill:${skill.name}`} className={cn(rowCls, "relative hover:bg-ink/[0.035] has-[[data-row-open]:focus-visible]:outline-2 has-[[data-row-open]:focus-visible]:-outline-offset-2 has-[[data-row-open]:focus-visible]:outline-focus")}>
        <button type="button" data-row-open="" aria-labelledby={`${id}-name ${id}-bots`} onClick={() => open(`skill:${skill.id}`, skill.name)}
          className="min-w-0 flex-1 cursor-pointer text-left outline-none after:absolute after:inset-0 after:rounded-lg after:content-['']">
          <RowText titleId={`${id}-name`} title={<span className="[overflow-wrap:anywhere]">{skill.name}</span>} hint={<SkillHint of={skill} />} />
        </button>
        <span id={`${id}-bots`} className="shrink-0 text-[13px] leading-[18px] text-ink-secondary"><UsedBy skill={skill} bots={view.bots} /></span>
        {hasButton && <SkillAction skill={skill} saves={view.saves} />}
        <ChevronRight size={14} aria-hidden="true" className="-mr-0.5 shrink-0 text-ink-tertiary rtl:-scale-x-100" />
      </div>
      <SaveFailed saves={view.saves} of={skill.id} />
    </>
  );
}

function UsedBy({ skill, bots }: { skill: AppSkillWire; bots: readonly Bot[] }): ReactNode {
  if (skill.everyBot) return t("appSkills.everyBot");
  const users = bots.filter((bot) => switchIsOn(bot, skill));
  if (!users.length) return t("appSkills.off");
  const names = listOf(users.map((bot) => bot.name));
  return (
    <span role="img" aria-label={names} title={names} className="relative flex items-center gap-1">
      {users.slice(0, FACES_MAX).map((bot) => <BotFace key={bot.id} bot={bot} />)}
      {users.length > FACES_MAX && <span className="ms-0.5 tabular-nums">+{users.length - FACES_MAX}</span>}
    </span>
  );
}

const ACTION_WORDS = { update: "appSkills.update", updated: "appSkills.updated", review: "appSkills.review", reviewed: "appSkills.reviewed" } as const;
const ActionWord = ({ shown }: { shown: keyof typeof ACTION_WORDS | undefined }) => <SameWidth words={Object.values(ACTION_WORDS).map((key) => t(key))} shown={shown && t(ACTION_WORDS[shown])} />;

function SkillAction({ skill, saves }: { skill: AppSkillWire; saves: SkillSaves }) {
  const { open } = useSubPage();
  const { name } = skill;
  if (skill.waiting !== "read") return <UpdateButton skill={skill} saves={saves} />;
  return <button type="button" aria-label={t("appSkills.reviewNamed", { name })} className={cn(pillCls, "relative")} onClick={() => open(`read:${skill.id}`, name)}><ActionWord shown="review" /></button>;
}

export function UpdateButton({ skill, saves }: { skill: AppSkillWire; saves: SkillSaves }) {
  if (!skill.update) return <span role="status" className={cn(pillCls, "relative cursor-default bg-transparent text-ink-secondary")}><ActionWord shown={saves.done(skill)} /></span>;
  const busy = saves.busy(skill.id);
  return <button type="button" aria-label={t("appSkills.updateNamed", { name: skill.name })} aria-busy={busy || undefined} disabled={busy} className={cn(pillCls, "relative")} onClick={() => void saves.update(skill)}><ActionWord shown="update" /></button>;
}

function OneBot({ bot, rows, saves }: { bot: Bot; rows: readonly Row[]; saves: SkillSaves }) {
  const only = t("appSkills.onlyFor", { name: bot.name });
  const drawn = (group: readonly Row[]) => group.map(({ id, skill, own, hasButton }) =>
    skill ? <SkillSwitch key={id} bot={bot} skill={skill} hasButton={hasButton} saves={saves} /> : own && <ProjectSkillSwitch key={id} bot={bot} skill={own} saves={saves} />);
  const on = rows.filter((row) => row.on), off = rows.filter((row) => !row.on);
  return (
    <>
      {bot.deviceOffline && <OfflineText name={bot.name} device={bot.device?.name ?? ""} />}
      {on.length > 0 && <Card footnote={!off.length && only}>{drawn(on)}</Card>}
      {off.length > 0 && <Card label={t("appSkills.off")} footnote={only} className={on.length ? "mt-3.5" : undefined}>{drawn(off)}</Card>}
    </>
  );
}

function SkillSwitch({ bot, skill, hasButton, saves }: { bot: Bot; skill: AppSkillWire; hasButton: boolean; saves: SkillSaves }) {
  const on = switchIsOn(bot, skill), key = switchKey(bot, skill.id);
  return (
    <>
      <SwitchRow data-panel-row={`skill:${skill.name}`} title={skill.name} hint={<SkillHint of={skill} />} checked={on} disabled={switchLocked(bot, skill) || saves.busy(key)}
        onChange={() => void saves.setForBot(bot, skill, !on)} extra={hasButton && <SkillAction skill={skill} saves={saves} />} />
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
        onChange={() => void saves.setProjectSkill(bot, skill.name, !on)} extra={<span className="shrink-0 text-[13px] leading-[18px] text-ink-secondary">{t("appSkills.fromProject")}</span>} />
      <SaveFailed saves={saves} of={key} />
    </>
  );
}
