import { useEffect, useId, useState, type KeyboardEvent } from "react";
import { TakoAvatar } from "@/components/atoms/Avatar";
import { NewBotDevice } from "@/components/organisms/computers/DeviceMenu";
import { BodyGrid, LookGrid } from "@/components/organisms/bot-panel/LookGrid";
import { WorkingDots } from "@/components/atoms/tako/WorkingIndicator";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { PICKER_COLORS, colorSwatch, type TakoColor } from "@/lib/mascot";
import { useStore } from "@/state/store";
import { TAKO_BODY_IDS, TAKO_LOOK_IDS, type TakoBodyId, type TakoLookId } from "../../../../../packages/shared/tako-looks";
import { Sheet } from "../Sheet";
import { haptic } from "../haptics";
import type { SheetPageProps } from "./registry";

const pick = <T,>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)]!;

function moveRadio(event: KeyboardEvent<HTMLDivElement>) {
  const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
  if (!step && event.key !== "Home" && event.key !== "End") return;
  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("[role='radio']"));
  const current = buttons.indexOf(event.target as HTMLButtonElement);
  if (current < 0) return;
  event.preventDefault();
  const index = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : (current + step + buttons.length) % buttons.length;
  buttons[index]?.focus();
  buttons[index]?.click();
}

export function CreateBotSheet({ open, onClose, onOpenChat }: SheetPageProps<"create">) {
  const { state, dispatch } = useStore();
  const [name, setName] = useState("");
  const [look, setLook] = useState<TakoLookId>(() => pick(TAKO_LOOK_IDS));
  const [color, setColor] = useState<TakoColor>(() => pick(PICKER_COLORS));
  const [body, setBody] = useState<TakoBodyId>(() => pick(TAKO_BODY_IDS));
  const [device, setDevice] = useState<string>();
  const [error, setError] = useState(false);
  const nameId = useId();
  const pending = state.botCreationPending === true;
  useEffect(() => { if (open) { setName(""); setDevice(undefined); setError(false); setLook(pick(TAKO_LOOK_IDS)); setColor(pick(PICKER_COLORS)); setBody(pick(TAKO_BODY_IDS)); } }, [open]);
  const create = () => {
    if (!name.trim() || pending) return;
    setError(false);
    dispatch({
      type: "newBot",
      device,
      choices: { name: name.trim(), color, look, body },
      preserveSelection: true,
      onCreated: (bot) => { haptic("success"); onClose(); onOpenChat(bot.id); },
      onError: () => { setError(true); haptic("error"); },
    });
  };
  return (
    <Sheet open={open} onClose={onClose} title={t("mobile.create.title")} full bodyClassName="flex flex-col">
      <form onSubmit={(event) => { event.preventDefault(); create(); }} className="flex flex-1 flex-col gap-4 px-4 pt-1">
        <div className="self-center pt-9">
          <TakoAvatar look={look} body={body} color={color} size={88} animated={false} label={t("mobile.create.preview")} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={nameId} className="px-4 text-[14px] font-medium text-ink-secondary">{t("mobile.create.name")}</label>
          <input id={nameId} name="botName" value={name} maxLength={80} autoComplete="off" enterKeyHint="done" onChange={(event) => setName(event.target.value)} placeholder={t("mobile.create.placeholder")} className="h-12 w-full rounded-[16px] border-0 bg-menu px-4 text-[17px] font-medium text-ink outline-none placeholder:text-ink-tertiary focus-visible:ring-2 focus-visible:ring-ink/30" />
        </div>
        <p className="-mb-2.5 px-4 text-[14px] font-medium text-ink-secondary">{t("botPanel.avatar.colour")}</p>
        <div className="flex flex-col rounded-[16px] bg-menu px-2 py-3">
        <div role="radiogroup" aria-label={t("mobile.create.colour")} onKeyDown={moveRadio} className="grid grid-cols-5 justify-items-center">
          {PICKER_COLORS.map((value) => (
            <button key={value} type="button" role="radio" aria-label={t(`mobile.create.colour.${value}`)} aria-checked={value === color} tabIndex={value === color ? 0 : -1} onClick={() => { if (value !== color) { setColor(value); haptic("pick"); } }} className="mobile-press flex size-11 items-center justify-center rounded-full">
              <span className={cn("size-[30px] rounded-full", value === color && "ring-2 ring-ink ring-offset-[3px] ring-offset-(--color-menu)")} style={{ background: colorSwatch(value) }} />
            </button>
          ))}
        </div>
        </div>
        <p className="-mb-2.5 px-4 text-[14px] font-medium text-ink-secondary">{t("botPanel.avatar.body")}</p>
        <div className="flex flex-col rounded-[16px] bg-menu px-2 py-3">
          <BodyGrid color={color} selected={body} onPick={(id) => { if (id !== body) { setBody(id); haptic("pick"); } }} />
        </div>
        <p className="-mb-2.5 px-4 text-[14px] font-medium text-ink-secondary">{t("botPanel.avatar.item")}</p>
        <div className="flex flex-col rounded-[16px] bg-menu px-2 py-3">
          <LookGrid color={color} selected={look} onPick={(id) => { if (id !== look) { setLook(id); haptic("pick"); } }} />
        </div>
        <div className="empty:hidden [--color-composer:var(--color-menu)] [&_[data-settings-group-head]]:px-4 [&_[data-settings-heading]]:text-[14px] [&_[data-settings-heading]]:font-medium [&_[data-settings-group-head]+div]:rounded-[16px]">
          {open && <NewBotDevice device={device} disabled={pending} onChange={setDevice} />}
        </div>
        <div className="mt-auto pt-2">
          <button type="submit" disabled={!name.trim() || pending} aria-busy={pending} aria-describedby={!name.trim() ? `${nameId}-hint` : undefined} className="mobile-press flex h-12 w-full items-center justify-center rounded-full bg-ink text-[16px] font-semibold text-app disabled:opacity-40">
            {pending ? <><WorkingDots size={4} /><span className="sr-only">{t("mobile.create.creating")}</span></> : t("mobile.create.submit")}
          </button>
          {!name.trim() && !pending && <p id={`${nameId}-hint`} className="mt-2 text-center text-[14px] font-medium text-ink-secondary">{t("mobile.create.needsName")}</p>}
          {error && <p role="alert" className="mt-3 text-center text-[15px] text-danger">{t("mobile.create.error")}</p>}
        </div>
      </form>
    </Sheet>
  );
}
