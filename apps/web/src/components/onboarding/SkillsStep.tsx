import { useEffect, useState } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { api } from "@/state/store";
import type { ImportableSkill } from "../../../../../packages/shared/app-skills";
import { byApp, FoundSkills, importLabel, importSkills, SEARCH_FROM, SkillAppLabel, useTicked } from "../skills/ImportSkills";
import { matchesSearch, NoMatches } from "../skills/parts";
import { Card } from "../ListRows";
import { SearchField } from "../ui/SearchField";
import { PRIMARY, QUIET, StepFrame } from "./FunnelSteps";
import { TourTako } from "./TourTakos";

const LOOK_MS = 5_000;
const MOST_USED = 4;

const lookForSkills = () => api<{ skills: ImportableSkill[] }>("/api/app-skills/import", { timeoutMs: LOOK_MS }).then(({ skills }) => skills, () => []);

export function useSkillsHere(): { skills: readonly ImportableSkill[]; looked: Promise<readonly ImportableSkill[]> } {
  const [looked] = useState(lookForSkills);
  const [skills, setSkills] = useState<readonly ImportableSkill[]>([]);
  useEffect(() => { void looked.then(setSkills); }, [looked]);
  return { skills, looked };
}

const mostUsed = (skills: readonly ImportableSkill[]) =>
  skills.filter((skill) => skill.uses).sort((one, two) => two.uses! - one.uses!).slice(0, MOST_USED);

export function SkillsStep({ skills, botId, onNext }: { skills: readonly ImportableSkill[]; botId: string | undefined; onNext: () => void }) {
  const [most] = useState(() => mostUsed(skills));
  const ticked = useTicked(most.map((skill) => skill.id));
  const [query, setQuery] = useState("");
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<{ note: string | null; someFailed: boolean }>({ note: null, someFailed: false });
  const { note, someFailed } = result, imported = note !== null && !someFailed;
  const many = skills.length >= SEARCH_FROM, rest = skills.filter((skill) => !most.includes(skill));
  const [mostShown, restShown] = [most, rest].map((group) => group.filter(matchesSearch(query))) as [ImportableSkill[], ImportableSkill[]];

  async function bringIn() {
    setImporting(true);
    const done = await importSkills(api, ticked.ids, botId);
    if (done.note === null) return onNext();
    setResult(done);
    setImporting(false);
  }
  const counted = (app: ImportableSkill["app"]) => {
    const count = rest.filter((skill) => skill.app === app).length;
    return most.some((skill) => skill.app === app) ? t("funnel.skills.more", { count }) : String(count);
  };

  return (
    <StepFrame art={<TourTako look="book" />} title={t("funnel.skills.title")} sub={t("funnel.skills.sub")} wide
      footer={<>
        {note && <p role="alert" className="absolute inset-x-0 bottom-full -mb-px bg-app px-6 pt-2 text-pretty text-[13px] leading-[18px] text-ink">{note}</p>}
        <button type="button" data-primary="" disabled={!imported && ticked.ids.size === 0} aria-busy={importing || undefined} onClick={imported ? onNext : () => { if (!importing) void bringIn(); }} className={PRIMARY}>
          {imported ? t("funnel.next") : importing ? t("appSkills.import.importing") : importLabel(ticked.ids.size)}
        </button>
        <button type="button" onClick={onNext} className={cn(QUIET, imported && "invisible")}>{t("notice.notNow")}</button>
      </>}>
      <div className="flex w-full max-w-[480px] flex-col gap-2 text-start">
        {many && <SearchField value={query} onChange={setQuery} label={t("funnel.skills.search", { count: skills.length })} />}
        <div className={cn("flex flex-col gap-[22px] overflow-y-auto pb-9 pt-2.5 [mask-image:linear-gradient(to_bottom,black_calc(100%-36px),transparent)] [scrollbar-width:none]", many ? "h-[max(190px,calc(100dvh-488px))]" : "max-h-[max(190px,calc(100dvh-488px))]")}>
          {!many ? <FoundSkills skills={[...most, ...rest]} ticked={ticked} /> : <>
            {mostShown.length > 0 && <FoundSkills label={t("funnel.skills.most")} skills={mostShown} ticked={ticked} />}
            {byApp(restShown).map(([app, ofApp]) => (
              <FoundSkills key={app} label={<SkillAppLabel app={app} />} action={<span className="text-[13px] leading-[18px] text-ink-secondary">{counted(app)}</span>} skills={ofApp} ticked={ticked} />
            ))}
            {!mostShown.length && !restShown.length && <Card><NoMatches query={query} onClear={() => setQuery("")} /></Card>}
          </>}
        </div>
      </div>
    </StepFrame>
  );
}
