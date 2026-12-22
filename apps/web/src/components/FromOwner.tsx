import type { ReactNode } from "react";

import { t } from "@/lib/i18n";
import { useOwnerRecord, type OwnerRecord } from "@/lib/owner-record";
import type { Bot, Group } from "@/state/store";
import { OfflineText } from "./OfflineDevice";
import { OnBotDevice } from "./OnBotDevice";

type Shown = Pick<Bot | Group, "name" | "device" | "deviceOffline">;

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

export function FromOwner({ bot, group, children }: { bot?: Bot; group?: Group; children: ReactNode }) {
  const record = useOwnerRecord(bot ? "bot" : "group", bot ?? group);
  const shown = (bot ?? group)!;
  return <OnBotDevice of={shown}>{record === "here" || shown.deviceOffline ? children : <OwnerRecordNotice record={record} of={shown} />}</OnBotDevice>;
}
