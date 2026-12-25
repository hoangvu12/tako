import { useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { listOf } from "@/lib/event-of";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import type { api } from "@/state/store";
import type { ImportableSkill } from "../../../../../packages/shared/app-skills";
import type { SkillSource } from "../../../../../packages/shared/setup-import";
import { Icon } from "../Icon";
import { Card, CheckRow, FormDialog, FormField, LabelAction, NoteRow, pillPrimaryCls, useSubPage } from "../ListRows";
import { ClaudeMark, CodexMark, GeminiMark, PiMark } from "../ProviderIcons";
import { EmptyNote } from "../ui/TakoPicture";
import { textFieldCls } from "../ui/GrokDialog";
import { SearchField } from "../ui/SearchField";
import { SteadyLabel } from "../ui/SteadyLabel";
import { Description, LoadFailed, matchesSearch, NoMatches } from "./parts";
import { skillAppName, type Read } from "./use-skills";

const MARKS: Partial<Record<SkillSource, typeof ClaudeMark>> = { claudeCode: ClaudeMark, codex: CodexMark, gemini: GeminiMark, pi: PiMark };
export const SEARCH_FROM = 13;

export function SkillAppLabel({ app }: { app: SkillSource }) {
  const Mark = MARKS[app];
  return <span className="flex items-center gap-1.5"><span aria-hidden="true">{Mark ? <Mark size={14} /> : <Icon name="skills" size={14} />}</span>{skillAppName(app)}</span>;
}

export const byApp = (skills: readonly ImportableSkill[]): Array<[SkillSource, ImportableSkill[]]> =>
  [...new Set(skills.map((skill) => skill.app))].map((app) => [app, skills.filter((skill) => skill.app === app)]);

export interface Ticked { ids: ReadonlySet<string>; set(ids: Iterable<string>): void }

export function useTicked(first: Iterable<string> = []): Ticked {
  const [ids, setIds] = useState<ReadonlySet<string>>(() => new Set(first));
  return { ids, set: (next) => setIds(new Set(next)) };
}

export function FoundSkills({ label, action, skills, ticked }: { label?: ReactNode; action?: ReactNode; skills: readonly ImportableSkill[]; ticked: Ticked }) {
  const flip = (id: string) => ticked.set(ticked.ids.has(id) ? [...ticked.ids].filter((one) => one !== id) : [...ticked.ids, id]);
  return (
    <Card label={label} action={action}>
      {skills.map((skill) => <CheckRow key={skill.id} title={skill.name} hint={<Description of={skill} />} checked={ticked.ids.has(skill.id)} onClick={() => flip(skill.id)} />)}
    </Card>
  );
}

export const importLabel = (count: number) => (count === 0 ? t("appSkills.import.title") : count === 1 ? t("appSkills.import.countOne") : t("appSkills.import.count", { count }));

export async function importSkills(request: typeof api, ids: Iterable<string>, botId?: string): Promise<{ note: string | null; someFailed: boolean }> {
  try {
    const { failed, filesLeftOut } = await request<{ failed: string[]; filesLeftOut: number }>("/api/app-skills/import", { method: "POST", body: JSON.stringify({ ids: [...ids], botId }) });
    return { note: failed.length ? t("appSkills.import.failed", { names: listOf(failed) }) : filesLeftOut ? t("appSkills.import.leftOut") : null, someFailed: failed.length > 0 };
  } catch (cause) {
    return { note: friendlyError(cause, t("appSkills.notSaved")), someFailed: true };
  }
}

export function ImportSkills({ found, request }: { found: Read<{ skills: ImportableSkill[] }>; request: typeof api }) {
  const { back } = useSubPage();
  const [query, setQuery] = useState("");
  const [importing, setImporting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const ticked = useTicked();
  if (!found.value) return found.failed && <Card><LoadFailed reload={found.reload} /></Card>;
  const skills = found.value.skills, shown = skills.filter(matchesSearch(query)), chosen = skills.filter((skill) => ticked.ids.has(skill.id));

  async function bringIn() {
    setImporting(true);
    const left = (await importSkills(request, chosen.map((skill) => skill.id))).note;
    if (left === null) return back();
    await found.reload();
    setNote(left);
    setImporting(false);
  }

  return (
    <>
      {skills.length >= SEARCH_FROM && <SearchField value={query} onChange={setQuery} label={t("appSkills.search")} />}
      {note && <Card><NoteRow tone="warn">{note}</NoteRow></Card>}
      {skills.length === 0 && !note && <Card><EmptyNote tako={{ look: "book" }} title={t("appSkills.import.nothing.title")} className="py-6">{t("appSkills.import.nothing.hint")}</EmptyNote></Card>}
      {skills.length > 0 && shown.length === 0 && <Card><NoMatches query={query} onClear={() => setQuery("")} /></Card>}
      {byApp(shown).map(([app, ofApp]) => {
        const ids = ofApp.map((skill) => skill.id), all = ids.every((id) => ticked.ids.has(id));
        return (
          <FoundSkills key={app} label={<SkillAppLabel app={app} />} skills={ofApp} ticked={ticked}
            action={<LabelAction onClick={() => ticked.set(all ? [...ticked.ids].filter((id) => !ids.includes(id)) : [...ticked.ids, ...ids])}>{t(all ? "appSkills.import.selectNone" : "appSkills.import.selectAll")}</LabelAction>} />
        );
      })}
      {skills.length > 0 && (
        <button type="button" className={cn(pillPrimaryCls, "self-end", chosen.length > 0 && "sticky bottom-10")} disabled={!chosen.length || importing} aria-busy={importing || undefined} onClick={() => void bringIn()}>
          <SteadyLabel words={[importLabel(chosen.length), t("appSkills.import.importing")]}>{importing ? t("appSkills.import.importing") : importLabel(chosen.length)}</SteadyLabel>
        </button>
      )}
    </>
  );
}

export function AddSkillLink({ request, onClose }: { request: typeof api; onClose: () => void }) {
  const [source, setSource] = useState("");
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add(link: string): Promise<string | null> {
    try {
      const { errors } = await request<{ errors: string[] }>("/api/app-skills", { method: "POST", body: JSON.stringify({ source: link.trim() }) });
      return errors.join(" ") || null;
    } catch (cause) {
      return friendlyError(cause, t("appSkills.link.failed"));
    }
  }
  async function save() {
    setAdding(true);
    const problem = await add(source);
    if (problem === null) return onClose();
    setError(problem);
    setAdding(false);
  }

  return (
    <FormDialog data-panel-modal="skill-link" title={t("appSkills.link.title")} saveLabel={adding ? t("appSkills.link.adding") : t("common.add")} canSave={Boolean(source.trim())} busy={adding}
      error={error} onSave={save} onClose={onClose}
      nativeForm={{ fields: [{ id: "source", label: t("appSkills.link.label"), value: source, placeholder: t("appSkills.link.placeholder"), kind: "url", required: true, autoFocus: true }], onSubmit: (values) => add(values.source ?? "") }}>
      <FormField label={t("appSkills.link.label")}>
        <input data-autofocus value={source} placeholder={t("appSkills.link.placeholder")} onChange={(event) => { setSource(event.target.value); setError(null); }} className={textFieldCls} />
      </FormField>
    </FormDialog>
  );
}
