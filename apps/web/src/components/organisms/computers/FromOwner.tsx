import type { ReactNode } from "react";

import { t } from "@/lib/i18n";
import { useOwnerRecord, type OwnerRecord } from "@/lib/owner-record";
import type { Bot } from "@/state/store";
import { OfflineText } from "@/components/organisms/app-frame/OfflineDevice";
import { OnBotDevice } from "@/components/organisms/app-frame/OnBotDevice";

type Shown = Pick<Bot, "name" | "device" | "deviceOffline">;

export function OwnerRecordNotice({ record, of }: { record: Exclude<OwnerRecord, "here">; of: Shown }) {
  if (of.deviceOffline) return <div className="px-6 pt-6"><OfflineText name={of.name} device={of.device?.name ?? ""} /></div>;
  return (
    <div className="flex flex-1 justify-center">
      <p role="status" className="max-w-sm px-6 py-8 text-center text-[13px] text-ink-secondary">
        {record === "reading" ? t("ownerRecord.reading") : t("otherDevice.unreachable", { name: of.name, device: of.device?.name ?? "" })}
      </p>
    </div>
  );
}

export function FromOwner({ bot, children }: { bot: Bot; children: ReactNode }) {
  const record = useOwnerRecord(bot);
  return <OnBotDevice of={bot}>{record === "here" || bot.deviceOffline ? children : <OwnerRecordNotice record={record} of={bot} />}</OnBotDevice>;
}
