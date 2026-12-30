import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { BOT_PROFILE_LIMITS } from "../../../../../../packages/shared/bot-profile";
import { Pressable } from "@/components/atoms/Pressable";
import { BareField } from "@/components/atoms/BareField";
import { PictureMark } from "@/components/atoms/PictureMark";
import { BotAvatar } from "@/components/atoms/Avatar";
import { useBotMarkState } from "@/components/organisms/sidebar/mascot-presence";
import { Icon } from "@/components/atoms/icons/Icon";
import type { BotPatch } from "./useBotSettingsDerived";

const NAME = "max-w-full rounded-field border border-transparent px-2.5 py-0.5 text-center text-title font-medium text-ink touch:min-h-11 ready:hover:bg-ink/[0.1]";

const EYES_CLEAR_OF_THE_PENCIL = { x: -1, y: 1 };

export function useInlineEdit(save: (value: string) => void) {
  const [draft, setDraft] = useState<string | null>(null);
  const settled = useRef(false);
  const refocusButton = useRef(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (draft !== null || !refocusButton.current) return;
    refocusButton.current = false;
    buttonRef.current?.focus();
  }, [draft]);
  const start = (value: string) => {
    settled.current = false;
    setDraft(value);
  };
  const commit = () => {
    if (draft !== null) save(draft);
    setDraft(null);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      settled.current = true;
      refocusButton.current = true;
      commit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      settled.current = true;
      refocusButton.current = true;
      setDraft(null);
    }
  };
  const onBlur = () => {
    if (settled.current) return;
    commit();
  };
  return { draft, setDraft, start, onKeyDown, onBlur, buttonRef };
}

export function PanelHero({ bot, patch, avatarRef, editorOpen, onToggleEditor }: {
  bot: Bot;
  patch: (patch: BotPatch) => void;
  avatarRef: RefObject<HTMLButtonElement | null>;
  editorOpen: boolean;
  onToggleEditor: () => void;
}) {
  const name = useInlineEdit((value) => {
    const next = value.trim();
    if (next && next !== bot.name) patch({ name: next });
  });
  const [hovered, setHovered] = useState(false);
  const markState = useBotMarkState(bot);

  return (
    <div className="group/hero flex flex-col items-center text-center">
      <Pressable
        ref={avatarRef}
        data-panel-avatar
        aria-label={t("botPanel.avatar.edit")}
        title={t("botPanel.avatar.tip")}
        data-tip-side="top"
        aria-expanded={editorOpen}
        onClick={onToggleEditor}
        onPointerEnter={(event) => setHovered(event.pointerType === "mouse")}
        onPointerLeave={() => setHovered(false)} className="group relative flex">
        <span className="flex transition-[filter] duration-fast ease-[ease] group-hover:brightness-[0.3] group-focus-visible:brightness-[0.3] group-aria-expanded:brightness-[0.3] touch:filter-none! motion-reduce:transition-none">
          <BotAvatar bot={bot} size={64} state={markState} gaze={hovered ? EYES_CLEAR_OF_THE_PENCIL : undefined} />
        </span>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center text-[#f5f5f5] opacity-0 transition-opacity duration-fast ease-[ease] group-hover:opacity-100 group-focus-visible:opacity-100 group-aria-expanded:opacity-100 touch:hidden motion-reduce:transition-none"
        >
          <Icon name="pencil" size={14} />
        </span>
        <PictureMark className="-bottom-1 -right-1 hidden size-6 touch:flex"><Icon name="pencil" size={12} /></PictureMark>
      </Pressable>

      <div data-panel-name-row className="mt-4 flex max-w-full flex-col items-center gap-1">
        <h2 className="flex min-w-0 max-w-full justify-center">
          {name.draft !== null ? (
            <BareField
              autoFocus
              data-panel-rename-input
              aria-label={t("botPanel.ui.botSettingsSimpleName")}
              placeholder={t("botPanel.ui.botSettingsSimpleName")}
              maxLength={BOT_PROFILE_LIMITS.name}
              value={name.draft}
              onValueChange={name.setDraft}
              onKeyDown={name.onKeyDown}
              onBlur={name.onBlur}
              className={cn(NAME, "min-w-[2ch] border-focus [field-sizing:content] phone-typing:text-title")}
            />
          ) : (
            <Pressable
              ref={name.buttonRef}
              data-panel-rename
              title={t("rename.named", { name: bot.name })}
              onClick={() => name.start(bot.name)} className={cn(NAME, "cursor-text truncate")}>
              {bot.name}
            </Pressable>
          )}
        </h2>

      </div>
    </div>
  );
}
