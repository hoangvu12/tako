import type { ComponentProps } from "react";

import type { CopyingModelId, OwnVoiceEnd } from "../../../../../../../../packages/shared/own-voices";
import { AudioLines } from "@/icons";
import { t } from "@/lib/i18n";
import { useOfferedParts } from "@/state/server-data/voice";
import { CardSettledRow } from "@/components/organisms/message-cards/AskCard";
import { failedBecause } from "../refusals";

export function VoiceRow({ name, ...row }: { name: string } & Omit<ComponentProps<typeof CardSettledRow>, "icon" | "label" | "ariaLabel">) {
  return <CardSettledRow icon={<AudioLines size={13} aria-hidden="true" />} label={name} ariaLabel={name} {...row} />;
}

function useModelName(id: CopyingModelId | null): string {
  const speaks = useOfferedParts().value?.speaks ?? [];
  return speaks.flatMap(({ models }) => models).find((one) => one.id === id)?.name ?? "";
}

export function FailedRow({ name, why, ...row }: { name: string; why: Extract<OwnVoiceEnd, { as: "failed" }>["why"] } & Pick<ComponentProps<typeof CardSettledRow>, "action" | "below">) {
  return <VoiceRow name={name} summary={failedBecause(why)} summaryWraps tone="failed" {...row} />;
}

export function MadeRow({ name, madeWith }: { name: string; madeWith: CopyingModelId }) {
  const model = useModelName(madeWith);
  return <VoiceRow name={name} summary={model && t("voice.own.madeWith", { model })} />;
}

export function EndedRow({ ended }: { ended: OwnVoiceEnd }) {
  if (ended.as === "made") return <MadeRow name={ended.name} madeWith={ended.madeWith} />;
  const name = ended.name || t("voice.own.myVoice");
  return ended.as === "failed" ? <FailedRow name={name} why={ended.why} /> : <VoiceRow name={name} summary={t("approval.status.cancelled")} tone="closed" />;
}
