import type { DictationForWork } from "../../../../../../../packages/shared/own-voices";
import type { Hears } from "../../../../../../../packages/shared/voice-presets";
import { TextButton } from "@/components/atoms/TextButton";
import { t } from "@/lib/i18n";
import { Warning } from "../choose/ModelRow";
import { ServiceLogo } from "../choose/ServiceLogo";
import { downloadSize, serviceName, type KeyedServiceId } from "../choose/services";
import { PartList } from "../presets/PartList";
import { OWN_SERVER, type Offer, type PartPick } from "../presets/part-list";

function hintFor(picked: Hears | null, offers: readonly Offer[], knows: string | undefined): string {
  if (!picked) return t("voice.own.writesDownNone");
  if (picked.from !== "local") return t("voice.own.writesDownOnline", { service: serviceName(picked.from) });
  const here = modelOf(picked, offers)?.onComputer, size = here && here.state.phase !== "ready" ? downloadSize(here.bytes) : null;
  if (knows) return size ? t("voice.own.knowsDownload", { language: knows, size }) : t("voice.own.knows", { language: knows });
  return size ? t("voice.own.writesDownDownload", { size }) : t("voice.own.writesDownHere");
}

const modelOf = ({ from, model }: Hears, offers: readonly Offer[]) => {
  const offer = offers.find((one) => one.from === from);
  return model === undefined ? offer?.recommended : offer?.models.find(({ id }) => id === model);
};

export function dictationFor(needs: DictationForWork | undefined, now: Hears | null, offers: readonly Offer[]): Hears | null {
  if (needs?.state === "online") return now?.from === needs.from ? now : { from: needs.from };
  const here = needs?.state === "here" && offers.find(({ from }) => from === "local")?.models.find(({ name }) => name === needs.name);
  return here ? { from: "local", model: here.id } : needs?.state === "none-picked" ? null : now;
}

export function offersThatKnow(offers: readonly Offer[], known: readonly { from: string; model?: string }[]): readonly Offer[] {
  return offers.flatMap((offer) => {
    const itsModels = known.filter(({ from }) => from === offer.from);
    return itsModels.length ? [{ ...offer, models: offer.models.filter(({ id }) => itsModels.some(({ model }) => model === undefined || model === id)) }] : [];
  });
}

export function serviceToSetUp(picked: Hears | null, offers: readonly Offer[]): KeyedServiceId | null {
  if (!picked || picked.from === "local") return null;
  return offers.find(({ from }) => from === picked.from)?.hasKey === false ? picked.from : null;
}

function SetUp({ service, onSetUp }: { service: KeyedServiceId; onSetUp(service: KeyedServiceId): void }) {
  const isOwnServer = service === OWN_SERVER;
  return (
    <Warning>
      {isOwnServer ? t("voice.own.serverNeedsAddress") : t("voice.parts.needsKeyToHear", { service: serviceName(service) })}{" "}
      <TextButton look="accent" size="inline" className="-mx-1.5" data-voice-own-set-up={service} onClick={() => onSetUp(service)}>{t(isOwnServer ? "voice.settings.ownServer.address" : "voice.key.add")}</TextButton>
    </Warning>
  );
}

export function DictationForRecording({ picked, offers, knows, onPick, onSetUp }: { picked: Hears | null; offers: readonly Offer[]; knows?: string; onPick(pick: Hears): void; onSetUp(service: KeyedServiceId): void }) {
  const title = t("voice.services.dictation"), toSetUp = serviceToSetUp(picked, offers);
  const value = !picked ? t("widget.choose") : picked.from === "local" ? modelOf(picked, offers)?.name ?? serviceName("local") : serviceName(picked.from);
  return (
    <div data-voice-own-dictation="" className="flex items-center gap-3 rounded-field bg-fill py-2.5 pe-2.5 ps-3.5 drawer:py-3">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-label font-medium text-ink drawer:text-lead">{title}</span>
        <span className="text-pretty text-small text-ink-secondary drawer:text-body">{toSetUp ? <SetUp service={toSetUp} onSetUp={onSetUp} /> : hintFor(picked, offers, knows)}</span>
      </span>
      <PartList part="hears" title={title} offers={offers} picked={picked ?? { from: null }} mark={picked ? <ServiceLogo id={picked.from} size={14} /> : null} value={value} reachesOverItsWindow
        onPick={({ from, model }: PartPick) => onPick({ from, ...(model ? { model } : {}) } as Hears)} />
    </div>
  );
}
