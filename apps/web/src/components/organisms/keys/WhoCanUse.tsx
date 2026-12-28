import { useState } from "react";
import type { LoginBots } from "../../../../../../packages/shared/logins";
import { BotAvatar } from "@/components/atoms/Avatar";
import { Button } from "@/components/atoms/Button";
import { CheckboxRow } from "@/components/atoms/Checkbox";
import { RadioGroup, RadioRow } from "@/components/atoms/Radio";
import { Dialog } from "@/components/molecules/Dialog";
import { DRAWER_CARD } from "@/components/molecules/drawer-look";
import { WindowPresence } from "@/components/molecules/Window";
import { Check } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { SettingsRow } from "@/mobile/sheets/SettingsRow";
import { useStorePart } from "@/state/store-part";

const ROW = "flex min-h-13 w-full items-center gap-3 bg-menu px-4 py-2.5 text-base font-medium leading-[22px] text-ink";

interface WhoCanUseProps {
  value: LoginBots;
  choices: ReadonlyArray<{ id: string; name: string }>;
  onChange: (value: LoginBots) => void;
  disabled: boolean;
}

export function WhoCanUse(props: WhoCanUseProps) {
  const { value, choices, disabled } = props;
  const [isChoosing, setIsChoosing] = useState(false);
  const names = value === "all" ? t("settings.logins.allBots") : choices.filter(({ id }) => value.includes(id)).map(({ name }) => name).join(", ");
  return <>
    <SettingsRow label={t("settings.logins.whoCanUse")} value={names || t("settings.logins.onlyThese")} onClick={disabled ? undefined : () => setIsChoosing(true)} chevron />
    <WindowPresence>{isChoosing && <WhoCanUseDialog key="who" {...props} onClose={() => setIsChoosing(false)} />}</WindowPresence>
  </>;
}

function WhoCanUseDialog({ value, choices, onChange, onClose }: WhoCanUseProps & { onClose: () => void }) {
  const known = useStorePart((state) => state.bots);
  const picked = value === "all" ? [] : value;
  const lead = value === "all" ? "all" : "chosen";
  return (
    <Dialog title={t("settings.logins.whoCanUse")} onClose={onClose} footer={<Button look="primary" onClick={onClose}>{t("common.done")}</Button>}>
      <div className="flex flex-col gap-4">
        <RadioGroup label={t("settings.logins.whoCanUse")} value={lead} onValueChange={(next) => onChange(next === "all" ? "all" : picked)} className={DRAWER_CARD}>
          {([["all", t("settings.logins.allBots")], ["chosen", t("settings.logins.onlyThese")]] as const).map(([choice, words]) => (
            <RadioRow key={choice} value={choice} className={ROW}>
              <span className="min-w-0 flex-1">{words}</span>
              <Check size={20} aria-hidden="true" className={cn("shrink-0", choice !== lead && "invisible")} />
            </RadioRow>
          ))}
        </RadioGroup>
        {value !== "all" && (
          <div className={DRAWER_CARD}>
            {choices.map((choice) => {
              const bot = known.find(({ id }) => id === choice.id);
              const isPicked = picked.includes(choice.id);
              return (
                <CheckboxRow key={choice.id} checked={isPicked} onCheckedChange={(isOn) => onChange(isOn ? [...picked, choice.id] : picked.filter((id) => id !== choice.id))} className={ROW}>
                  {bot && <BotAvatar bot={bot} size={32} label="" animated={false} />}
                  <span className="min-w-0 flex-1 truncate" dir="auto">{choice.name}</span>
                  <span aria-hidden="true" className={cn("flex size-5.5 shrink-0 items-center justify-center rounded-[7px]", isPicked ? "bg-primary text-primary-ink" : "bg-fill-pressed")}>
                    {isPicked && <Check size={15} />}
                  </span>
                </CheckboxRow>
              );
            })}
          </div>
        )}
      </div>
    </Dialog>
  );
}
