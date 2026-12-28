import type { ReactNode } from "react";

import { t } from "@/lib/i18n";
import { useOwnerRecord, type OwnerRecord } from "@/lib/owner-record";
import type { Bot } from "@/state/store";
import { OfflineText } from "@/components/organisms/app-frame/OfflineDevice";
import { OnBotDevice } from "@/components/organisms/app-frame/OnBotDevice";
import { EmptyNote } from "@/components/molecules/EmptyNote";

type Shown = Pick<Bot, "name" | "device" | "deviceOffline">;

export function OwnerRecordNotice({ record, of }: { record: Exclude<OwnerRecord, "here">; of: Shown }) {
  if (of.deviceOffline) return <div className="px-6 pt-6"><OfflineText name={of.name} device={of.device?.name ?? ""} /></div>;
  return (
    <EmptyNote role="status" className="mx-auto max-w-sm flex-1">
      {record === "reading" ? t("ownerRecord.reading") : t("otherDevice.unreachable", { name: of.name, device: of.device?.name ?? "" })}
    </EmptyNote>
  );
}

export function FromOwner({ bot, children }: { bot: Bot; children: ReactNode }) {
  const record = useOwnerRecord(bot);
  return <OnBotDevice of={bot}>{record === "here" || bot.deviceOffline ? children : <OwnerRecordNotice record={record} of={bot} />}</OnBotDevice>;
}
