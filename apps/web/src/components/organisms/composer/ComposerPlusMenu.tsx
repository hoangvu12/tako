import { useRef } from "react";
import { Camera, Images, MousePointer2, Paperclip, Plus, Target, X } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { systemMenu } from "@/lib/system-menu";
import { Menu, MenuTrigger, type MenuRow } from "@/components/molecules/Menu";
import type { AttachChoices } from "./ComposerFilePickers";
import { SIMPLE_CONTROL } from "./composer-simple";
import { Icon } from "@/components/atoms/icons/Icon";

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus";

const PLUS = cn("flex shrink-0 items-center justify-center", FOCUS_RING, SIMPLE_CONTROL);
const CIRCLE_PLUS = "flex size-8 shrink-0 items-center justify-center rounded-full text-ink-secondary transition-colors duration-[120ms] hover:text-ink";

export function GoalChip({ onTurnOff }: { onTurnOff: () => void }) {
  const off = t("composer.goal.offSolo");
  return (
    <button
      type="button"
      data-goal-chip
      aria-label={off}
      title={off}
      onClick={onTurnOff}
      className={cn("group/goal flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full bg-fill ps-2.5 pe-2 text-[13px] text-ink-secondary transition-colors hover:bg-fill-hover hover:text-ink", FOCUS_RING)}
    >
      <Target size={14} aria-hidden="true" />
      {t("composer.goal.soloAria")}
      <X size={12} aria-hidden="true" className="text-ink-tertiary group-hover/goal:text-ink" />
    </button>
  );
}

export function ComposerPlusMenu({ onAttach, attachChoices, onPoint, circle = false }: {
  onAttach: () => void;
  onPoint?: () => void;
  attachChoices?: AttachChoices;
  circle?: boolean;
}) {
  const items: MenuRow[] = [
    ...(attachChoices ? [
      { key: "attach:photos", label: t("composer.attach.photos"), icon: <Images size={16} />, onSelect: attachChoices.photos },
      { key: "attach:camera", label: t("composer.attach.camera"), icon: <Camera size={16} />, onSelect: attachChoices.camera },
    ] : []),
    { key: "attach", label: t(attachChoices ? "composer.attach.files" : "composer.attachFiles"), icon: circle || attachChoices ? <Paperclip size={16} /> : <Icon name="paperclip" size={16} />, onSelect: onAttach },
    ...(onPoint ? [{ key: "point", label: t("composer.pointAtScreen"), icon: <MousePointer2 size={16} />, onSelect: onPoint }] : []),
  ];
  const native = circle ? systemMenu() : null;
  if (native) return <NativePlusButton items={items} native={native} />;
  const face = circle ? <Plus size={22} aria-hidden="true" /> : <Icon name="plus" variant="filled" size={16} />;
  if (!circle && items.length === 1) {
    return (
      <button type="button" data-composer-plus onClick={onAttach} aria-label={t("composer.attachFiles")} className={PLUS}>
        {face}
      </button>
    );
  }
  return (
    <Menu wide={circle} label={t("composer.add")} rows={items} side="top" align="start">
      <MenuTrigger data-composer-plus aria-label={t("composer.add")} title={t("composer.add")} className={circle ? cn(CIRCLE_PLUS, "aria-expanded:text-ink") : cn(PLUS, "aria-expanded:bg-fill-hover aria-expanded:text-ink")}>
        {face}
      </MenuTrigger>
    </Menu>
  );
}

const ATTACH_SYMBOL: Record<string, string> = {
  "attach:photos": "photo.on.rectangle",
  "attach:camera": "camera",
  attach: "paperclip",
};

function NativePlusButton({ items, native }: {
  items: MenuRow[];
  native: NonNullable<ReturnType<typeof systemMenu>>;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  return (
    <button
      ref={buttonRef}
      type="button"
      data-composer-plus
      aria-haspopup="menu"
      aria-label={t("composer.add")}
      title={t("composer.add")}
      className={CIRCLE_PLUS}
      onClick={() => {
        const anchor = buttonRef.current?.getBoundingClientRect();
        if (!anchor) return;
        void native(anchor, items.map((item) => ({
          key: item.key,
          label: item.label,
          symbol: ATTACH_SYMBOL[item.key],
          disabled: item.disabled,
        }))).then((key) => {
          if (key !== null) items.find((item) => item.key === key)?.onSelect?.();
        });
      }}
    >
      <Plus size={22} aria-hidden="true" />
    </button>
  );
}
