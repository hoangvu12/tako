import type { ReactNode } from "react";
import { ArrowLeft, ExternalLink } from "@/icons";
import { openExternalLink } from "@/lib/app-links";
import { t } from "@/lib/i18n";
import { Fact, Facts } from "../frame/Facts";
import { Box } from "../frame/Shell";
import { RefreshPrices } from "./RefreshPrices";

export const RESULTS_GRID = "mx-auto grid max-w-[828px] grid-cols-2 gap-3 @[600px]:grid-cols-[repeat(auto-fill,minmax(176px,1fr))] @[600px]:gap-x-5 @[600px]:gap-y-7";

export function Page({ back, photo, children }: { back?: { label: string; go(): void }; photo?: ReactNode; children: ReactNode }) {
  return (
    <article className="mx-auto flex w-full min-w-0 max-w-[912px] flex-col gap-4">
      {back && <button type="button" onClick={back.go} className="ui-button ui-button-pill gap-1.5 self-start ps-2.5"><ArrowLeft size={16} aria-hidden="true" />{back.label}</button>}
      <div className="flex min-w-0 flex-col gap-4 @[640px]:grid @[640px]:grid-cols-[468fr_minmax(280px,380fr)] @[640px]:items-start @[640px]:gap-8">
        {photo}
        <div className="flex min-w-0 flex-col gap-4">{children}</div>
      </div>
    </article>
  );
}

export function PageTitle({ children }: { children: string }) {
  return <h2 dir="auto" className="break-words text-[26px] font-semibold leading-8">{children}</h2>;
}

export function OpenPage({ url }: { url: string }) {
  return <button type="button" onClick={() => void openExternalLink(url)} className="ui-button ui-button-pill ui-button-lg gap-1.5">{t("cards.openPage")}<ExternalLink size={14} aria-hidden="true" /></button>;
}

export function OldPrices({ message, sendAsPerson }: { message: string; sendAsPerson(text: string): void }) {
  return (
    <p className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 text-[13px] leading-[18px] text-ink-secondary">
      {t("cards.travel.pricesOld")}<RefreshPrices message={message} sendAsPerson={sendAsPerson} className="-me-3" />
    </p>
  );
}

export function KnownFacts({ facts }: { facts: [label: string, value: string | undefined][] }) {
  const known = facts.filter((fact): fact is [string, string] => fact[1] !== undefined);
  return known.length > 0 && <Box><Facts>{known.map(([label, value]) => <Fact key={label} label={label}><span dir="auto" className="break-words">{value}</span></Fact>)}</Facts></Box>;
}
