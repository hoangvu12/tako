import { useEffect, useRef, useState } from "react";

import type { PartsServiceId, Thinks, WirePreset } from "../../../../../../../packages/shared/voice-presets";
import { t } from "@/lib/i18n";
import { modelsPageHere, openSettings } from "@/lib/open-settings";
import { friendlyError } from "@/lib/plain-error";
import { changePartsOfPreset, settingsAsSavedNow } from "@/state/server-data/voice";
import { engineName } from "@/lib/limit-resets";
import { providerName } from "@/lib/simple-model-menu";
import { useStore, type InstanceInfo } from "@/state/store";
import { ProviderMark } from "@/components/atoms/icons/ProviderIcons";
import { ModelRow, secondLine } from "@/components/organisms/voice/choose/ModelRow";
import { ServiceLogo } from "@/components/organisms/voice/choose/ServiceLogo";
import { serviceName } from "@/components/organisms/voice/choose/services";
import type { MixOnTheWire } from "./HearsRow";
import { forgetThinkingThatLeft, useThinkingThatLeft } from "./part-list";
import { BUTTON_BESIDE_A_PILL, PartRow, partTitle, PartValue } from "./PartRow";
import { ThinksPicker } from "./ThinksPicker";

export function SignIn() {
  const { dispatch } = useStore();
  if (!modelsPageHere()) return null;
  return <button type="button" data-voice-part-sign-in="" className={BUTTON_BESIDE_A_PILL} onClick={() => dispatch(openSettings("models"))}>{t("accounts.signIn")}</button>;
}

export function aiPickedToThink({ parts }: Pick<WirePreset, "parts">, instances: readonly InstanceInfo[]): string {
  const pick = "live" in parts || parts.thinks.by !== "tako" ? undefined : parts.thinks.pick;
  const here = instances.find((instance) => instance.instanceId === pick?.instanceId);
  return here ? providerName(here) : pick ? engineName(pick.engine) : "";
}

export function whyNothingThinks(preset: MixOnTheWire, instances: readonly InstanceInfo[]): { warning: string; leadsToSignIn: boolean } | null {
  const { parts: { thinks }, models, needs } = preset;
  const need = needs.find((one) => one.kind === "engine");
  if (!need) return null;
  const pick = thinks.by === "tako" ? thinks.pick : undefined;
  const ai = aiPickedToThink(preset, instances);
  if (need.why === "ai-not-ready") return { warning: t("voice.parts.aiNotReady", { ai }), leadsToSignIn: true };
  if (need.why === "model-gone") return { warning: t("voice.parts.modelGone", { ai, model: models.thinks ?? pick?.model ?? "" }), leadsToSignIn: false };
  if (need.why === "no-functions") return { warning: t("voice.presets.noFunctions"), leadsToSignIn: false };
  if (need.why === "nothing-picked") return { warning: t("voice.parts.pickModel"), leadsToSignIn: false };
  return { warning: t("voice.parts.noAi"), leadsToSignIn: true };
}

function ThinksOfOwnPreset({ preset }: { preset: MixOnTheWire }) {
  const { state, dispatch } = useStore();
  const [trouble, setTrouble] = useState<string | null>(null);
  const [sent, setSent] = useState<Thinks | null>(null);
  const [answered, setAnswered] = useState<MixOnTheWire | null>(null);
  const saves = useRef(Promise.resolve());
  const asRead = JSON.stringify(preset.parts.thinks);
  useEffect(() => setAnswered(null), [asRead]);
  const now = answered ?? preset;
  const { id, parts, models, thinksUnpicked, thinksPickHere, thinksFrom } = now;
  const nothingThinks = whyNothingThinks(now, state.instances);
  const left = useThinkingThatLeft(id);
  const leftModel = left?.name ?? left?.model;
  const save = (thinks: Thinks) => {
    forgetThinkingThatLeft(id);
    setTrouble(null);
    setSent(thinks);
    saves.current = saves.current.then(async () => {
      try {
        const saved = await changePartsOfPreset<MixOnTheWire>(id, { thinks });
        setAnswered(saved);
      } catch (cause) {
        setTrouble(friendlyError(cause));
      }
      setSent((waiting) => (waiting === thinks ? null : waiting));
      await settingsAsSavedNow().then((config) => dispatch({ type: "configStatus", config }), () => {});
    });
  };
  return (
    <PartRow part="thinks" warning={trouble ?? nothingThinks?.warning}
      subtitle={left && leftModel ? secondLine(t("voice.presets.wasOnlyInService", { model: leftModel, service: serviceName(left.service) })) : undefined}>
      {nothingThinks?.leadsToSignIn && <SignIn />}
      <ThinksPicker thinks={sent ?? parts.thinks} answersUnpicked={thinksUnpicked} pickHere={sent ? undefined : thinksPickHere} isBeingTried={sent !== null} name={sent ? undefined : models.thinks} label={partTitle("thinks")}
        itsOwnModels={thinksFrom ?? null} onPick={save} />
    </PartRow>
  );
}

export function ThinksRow({ preset, picksItsAnsweringModel }: { preset: MixOnTheWire; picksItsAnsweringModel: PartsServiceId | null }) {
  const { state } = useStore();
  const { parts: { thinks }, models, thinksUnpicked } = preset;
  if (picksItsAnsweringModel) {
    return <ModelRow id={picksItsAnsweringModel} use="answering" title={partTitle("thinks")} mark={<ServiceLogo id={picksItsAnsweringModel} size={14} />} row={({ subtitle, warning, children }) => <PartRow part="thinks" subtitle={subtitle} warning={warning}>{children}</PartRow>} />;
  }
  if (preset.setInAgent) return <PartRow part="thinks"><PartValue mark={<ServiceLogo id="elevenlabs" size={14} />} name={t("voice.models.setIn", { agent: preset.setInAgent.name })} /></PartRow>;
  if (preset.name !== undefined) return <ThinksOfOwnPreset preset={preset} />;
  if (thinks.by === "service") return <PartRow part="thinks">{models.thinks && <PartValue mark={<ServiceLogo id={thinks.service} size={14} />} name={models.thinks} />}</PartRow>;
  const nothingThinks = whyNothingThinks(preset, state.instances);
  const engine = (thinks.pick ?? thinksUnpicked)?.engine;
  return (
    <PartRow part="thinks" warning={nothingThinks?.warning}>
      {nothingThinks?.leadsToSignIn && <SignIn />}
      {models.thinks && <PartValue mark={engine && <ProviderMark driverKind={engine} size={14} />} name={models.thinks} />}
    </PartRow>
  );
}
