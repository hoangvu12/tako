import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from "react";
import { cn } from "@/lib/cn";
import { clipboardImageFiles } from "@/lib/composer-attachments";
import { t } from "@/lib/i18n";
import { TAKO_COLOR_LABEL, PICKER_COLORS, colorSwatch, type TakoState } from "@/lib/mascot";
import { phoneApp } from "@/lib/store-app";
import type { LocaleKey } from "@/locales";
import type { Bot } from "@/state/store";
import { showsOwnPicture } from "../../../../../../packages/shared/bot-avatar";
import { takoBodyId, takoLookId } from "../../../../../../packages/shared/tako-looks";
import { BodyGrid, LookGrid } from "./LookGrid";
import { PhotoStep } from "@/components/molecules/PhotoStep";
import { NO_PICTURE_PATCH, type AvatarPatch } from "./avatar-editing";
import { openProfilePhoto, storeProfilePhoto, UNTOUCHED_FRAMING, type ProfilePhoto } from "@/components/molecules/profile-photo";
import { mdPrimaryCls, mdSecondaryCls } from "@/components/molecules/GrokDialog";
import { SegmentedTabs } from "@/components/atoms/SegmentedTabs";

type AvatarTab = "bot" | "upload";
type TakoPick = Pick<AvatarPatch, "takoBody" | "look">;

export function AvatarEditorCard({ bot, onPatch, onClose }: {
  bot: Bot;
  activeState: TakoState;
  onPatch: (patch: AvatarPatch) => void;
  onClose: () => void;
}) {
  const ownPicture = showsOwnPicture(bot);
  const [tab, setTab] = useState<AvatarTab>("bot");
  const [picked, setPicked] = useState<TakoPick>({});
  const [photo, setPhoto] = useState<ProfilePhoto | null>(null);
  const [problem, setProblem] = useState<LocaleKey | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const card = cardRef.current;
    if (!card || typeof card.querySelector !== "function") return;
    (card.querySelector<HTMLElement>('[aria-pressed="true"]') ?? card.querySelector<HTMLElement>("button"))?.focus();
  }, []);
  const opened = photo?.picture.src;
  useEffect(() => (opened ? () => URL.revokeObjectURL(opened) : undefined), [opened]);

  const pick = (choice: TakoPick) => (ownPicture ? setPicked((current) => ({ ...current, ...choice })) : onPatch(choice));
  const openTab = (next: AvatarTab) => {
    setTab(next);
    setPhoto(null);
    setProblem(null);
  };
  const removePicture = () => {
    onPatch(NO_PICTURE_PATCH);
    setPicked({});
    cardRef.current?.focus();
  };
  const openFile = async (file: File) => {
    openTab("upload");
    const picture = await openProfilePhoto(file);
    if (typeof picture === "string") setProblem(picture);
    else setPhoto({ picture, framing: UNTOUCHED_FRAMING });
  };
  const onPaste = (event: ClipboardEvent<HTMLDivElement>) => {
    const [file] = clipboardImageFiles(event.clipboardData);
    if (!file) return;
    event.preventDefault();
    event.stopPropagation();
    void openFile(file);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-label={t("botPanel.avatar.edit")}
      ref={cardRef}
      tabIndex={-1}
      data-panel-avatar-editor
      data-takes-drops
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      className="popover-surface absolute inset-x-[-5px] top-[78px] z-30 overflow-hidden rounded-[16px] border border-ink/[0.08] bg-menu text-left shadow-(--shadow-popover) outline-none"
    >
      <div className="flex items-center justify-between gap-2 border-b-[0.5px] border-ink/10 p-2">
        <SegmentedTabs
          attr="data-avatar-tab"
          label={t("botPanel.avatar.edit")}
          value={tab}
          onChange={openTab}
          tabs={[{ value: "bot", label: t("botPanel.avatar.tabBot") }, { value: "upload", label: t("botPanel.avatar.tabUpload") }]}
        />
        {ownPicture && (
          <button type="button" data-avatar-remove onClick={removePicture}
            className="relative h-[26px] shrink-0 cursor-pointer rounded-full px-2 text-[13px] leading-[18px] text-ink-secondary before:absolute before:-inset-y-2 before:inset-x-0 hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
            {t("botPanel.avatar.remove")}
          </button>
        )}
      </div>
      <div className="p-3">
        {tab === "bot" && (
          <div className="flex flex-col gap-3">
            <div className="px-1 text-[12px] leading-4 text-ink-secondary">{t("botPanel.avatar.colour")}</div>
            <div aria-label={t("botPanel.avatar.colors")} className="mx-auto flex w-[232px] flex-wrap justify-center gap-2 py-2">
              {PICKER_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  aria-pressed={bot.color === color}
                  aria-label={t("botPanel.avatar.colorNamed", { color: t(TAKO_COLOR_LABEL[color]) })}
                  title={t(TAKO_COLOR_LABEL[color])}
                  onClick={() => onPatch({ color })}
                  className="flex size-8 cursor-pointer items-center justify-center rounded-full border border-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                >
                  <span
                    className={cn("size-6 rounded-full", bot.color === color && "shadow-[0_0_0_3px_var(--color-menu),0_0_0_4px_rgb(28_28_28/0.24)]")}
                    style={{ background: colorSwatch(color) }}
                  />
                </button>
              ))}
            </div>
            <div className="px-1 text-[12px] leading-4 text-ink-secondary">{t("botPanel.avatar.body")}</div>
            <BodyGrid color={bot.color} faceColor={bot.mascotFaceColor} selected={ownPicture ? picked.takoBody ? takoBodyId(picked.takoBody) : null : takoBodyId(bot.takoBody)} onPick={(takoBody) => pick({ takoBody })} />
            <div className="px-1 text-[12px] leading-4 text-ink-secondary">{t("botPanel.avatar.item")}</div>
            <LookGrid color={bot.color} faceColor={bot.mascotFaceColor} selected={ownPicture ? picked.look ? takoLookId(picked.look) : null : takoLookId(bot.look)} onPick={(look) => pick({ look })} />
            {ownPicture && (
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={onClose} className={mdSecondaryCls}>{t("common.cancel")}</button>
                <button type="button" data-avatar-set disabled={!picked.takoBody && !picked.look} onClick={() => { onPatch({ ...picked, ...NO_PICTURE_PATCH }); onClose(); }} className={mdPrimaryCls}>{t("botPanel.avatar.set")}</button>
              </div>
            )}
          </div>
        )}
        {tab === "upload" && !photo && <PictureDrop problem={problem} onFile={(file) => void openFile(file)} />}
        {tab === "upload" && photo && (
          <PictureCrop
            threadId={bot.threadId}
            photo={photo}
            onFrame={(framing) => setPhoto({ ...photo, framing })}
            onRestart={() => { openTab("upload"); cardRef.current?.focus(); }}
            onStored={(avatarUrl) => { onPatch({ ...NO_PICTURE_PATCH, avatarUrl, avatarCrop: "circle" }); onClose(); }}
          />
        )}
      </div>
    </div>
  );
}

function PictureDrop({ problem, onFile }: { problem: LocaleKey | null; onFile: (file: File) => void }) {
  const [over, setOver] = useState(false);
  const phone = phoneApp();
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setOver(false);
    const file = event.dataTransfer.files[0];
    if (file) onFile(file);
  };
  return (
    <div className={cn("flex flex-col gap-2", phone ? "h-[132px]" : "h-[214px]")}>
      <div
        data-avatar-drop
        onDragOver={(event) => { event.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cn("flex min-h-0 flex-1 flex-col items-center justify-center gap-2.5 rounded-[10px] text-[15px] leading-[22px] text-ink-secondary", !phone && "border border-dashed", over ? "border-accent bg-ink/[0.06]" : "border-ink/24")}
      >
        {!phone && <><span>{t("botPanel.avatar.dropHere")}</span><span className="text-[13px] leading-[18px] text-ink-tertiary">{t("botPanel.avatar.or")}</span></>}
        <label className={cn(mdSecondaryCls, "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-focus", phone && "h-11 px-5 text-[15px]")}>
          {t(phone ? "botPanel.avatar.choose" : "botPanel.avatar.browse")}
          <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="sr-only" onChange={(event) => {
            const file = event.target.files?.[0];
            event.currentTarget.value = "";
            if (file) onFile(file);
          }} />
        </label>
      </div>
      {problem && <p role="alert" className="m-0 text-center text-[12px] leading-4 text-danger">{t(problem)}</p>}
    </div>
  );
}

function PictureCrop({ photo, threadId, onFrame, onRestart, onStored }: {
  photo: ProfilePhoto;
  threadId: string;
  onFrame: (framing: ProfilePhoto["framing"]) => void;
  onRestart: () => void;
  onStored: (avatarUrl: string) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const save = async () => {
    setSaving(true);
    setFailed(false);
    try {
      onStored(await storeProfilePhoto(photo, { type: "image/png", threadId }));
    } catch {
      setFailed(true);
      setSaving(false);
    }
  };
  return (
    <div className="mx-auto flex max-w-[300px] flex-col gap-3.5 pb-4 pt-1">
      <PhotoStep {...photo} onFrame={onFrame} problem={failed ? "settings.profile.saveError" : null} />
      <div className="grid grid-cols-2 gap-2">
        <button type="button" disabled={saving} onClick={onRestart} className={mdSecondaryCls}>{t("botPanel.avatar.chooseAnother")}</button>
        <button type="button" data-avatar-set disabled={saving} onClick={() => void save()} className={mdPrimaryCls}>{t(saving ? "settings.profile.saving" : "botPanel.avatar.set")}</button>
      </div>
    </div>
  );
}
