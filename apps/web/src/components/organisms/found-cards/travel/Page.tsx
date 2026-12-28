import { t } from "@/lib/i18n";
import { Fact, Facts } from "@/components/organisms/found-cards/frame/Facts";
import { Box } from "@/components/organisms/found-cards/frame/Shell";
import { RefreshPrices } from "./RefreshPrices";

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
