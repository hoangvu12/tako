import { useRef } from "react";
import { Camera, Images, MousePointer2, Paperclip, Plus, Target, X } from "@/icons";
import { t } from "@/lib/i18n";
import { systemMenu } from "@/lib/system-menu";
import { Menu, MenuTrigger, type MenuRow } from "@/components/molecules/Menu";
import type { AttachChoices } from "./ComposerFilePickers";
import { IconButton, type IconButtonProps } from "@/components/atoms/IconButton";
import { Pressable } from "@/components/atoms/Pressable";
import { Icon } from "@/components/atoms/icons/Icon";

export function GoalChip({ onTurnOff }: { onTurnOff: () => void }) {
  const off = t("composer.goal.offSolo");
  return (
    <Pressable
      data-goal-chip=""
      aria-label={off}
      title={off}
      onClick={onTurnOff}
      className="flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full bg-fill ps-2.5 pe-2 text-label text-ink hover:bg-fill-hover"
    >
      <Target size={14} aria-hidden="true" />
      {t("composer.goal.soloAria")}
      <X size={12} aria-hidden="true" className="text-ink-secondary" />
    </Pressable>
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
  if (!circle && items.length === 1) return <PlusButton circle={false} label={t("composer.attachFiles")} onClick={onAttach} />;
  return (
    <Menu wide={circle} label={t("composer.add")} rows={items} side="top" align="start">
      <MenuTrigger render={<PlusButton circle={circle} label={t("composer.add")} />} />
    </Menu>
  );
}

function PlusButton({ circle, ...button }: Omit<IconButtonProps, "children" | "look" | "size" | "square"> & { circle: boolean }) {
  return (
    <IconButton {...button} look={circle ? "quiet" : "muted"} size={circle ? "window" : "row"} data-composer-plus="">
      {circle ? <Plus size={22} /> : <Icon name="plus" variant="filled" size={16} />}
    </IconButton>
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
    <PlusButton
      ref={buttonRef}
      circle
      aria-haspopup="menu"
      label={t("composer.add")}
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
    />
  );
}
