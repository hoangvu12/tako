import { use, useEffect, useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { cn } from "@/lib/cn";
import { clipboardImageFiles } from "@/lib/composer-attachments";
import { t } from "@/lib/i18n";
import { TAKO_COLOR_LABEL, PICKER_COLORS, colorSwatch } from "@/lib/mascot";
import { phoneApp } from "@/lib/store-app";
import type { LocaleKey } from "@/locales";
import type { Bot } from "@/state/store";
import { showsOwnPicture } from "../../../../../../packages/shared/bot-avatar";
import { takoBodyId, takoLookId } from "../../../../../../packages/shared/tako-looks";
import { BodyGrid, LookGrid } from "./LookGrid";
import { DRAWER_STUCK_ACTIONS } from "@/components/molecules/drawer-look";
import { PhotoStep } from "@/components/molecules/PhotoStep";
import { NO_PICTURE_PATCH, type AvatarPatch } from "./avatar-editing";
import { openProfilePhoto, storeProfilePhoto, UNTOUCHED_FRAMING, type ProfilePhoto } from "@/components/molecules/profile-photo";
import { InDrawer } from "@/components/molecules/Window";
import { BotAvatar } from "@/components/atoms/Avatar";
import { Button } from "@/components/atoms/Button";
import { Pressable } from "@/components/atoms/Pressable";
import { TabList, TabPanel, Tabs } from "@/components/atoms/Tabs";
import { Problem } from "@/components/molecules/Problem";

const PART_NAME = "px-1 text-small text-ink-secondary drawer:px-[11px]";

type AvatarTab = "bot" | "upload";
type TakoPick = Pick<AvatarPatch, "takoBody" | "look">;

export function AvatarEditorCard({ bot, onPatch, onClose }: {
  bot: Bot;
  onPatch: (patch: AvatarPatch) => void;
  onClose: () => void;
}) {
  const ownPicture = showsOwnPicture(bot);
  const coversTheBot = use(InDrawer);
  const [tab, setTab] = useState<AvatarTab>("bot");
  const [picked, setPicked] = useState<TakoPick>({});
  const [photo, setPhoto] = useState<ProfilePhoto | null>(null);
  const [problem, setProblem] = useState<LocaleKey | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  useEffect(() => cardRef.current?.querySelector<HTMLElement>("[aria-pressed=true]")?.focus(), []);
  const opened = photo?.picture.src;
  useEffect(() => (opened ? () => URL.revokeObjectURL(opened) : undefined), [opened]);

  const isPicked = Boolean(picked.takoBody || picked.look);
  const asItWillLook = isPicked ? { ...bot, ...picked, ...NO_PICTURE_PATCH } : bot;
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

  return (
    <div
      ref={cardRef}
      tabIndex={-1}
      data-takes-drops
      onPaste={onPaste}
      className="min-h-0 overflow-y-auto overscroll-contain rounded-[inherit] border border-edge text-start outline-none drawer:overflow-visible drawer:rounded-none drawer:border-0"
    >
      <Tabs value={tab} onValueChange={openTab}>
        <div className="sticky top-0 z-1 flex items-center justify-between gap-2 border-b-[0.5px] border-ink/10 bg-(--popup-surface) p-2 drawer:-mx-4 drawer:border-0 drawer:bg-(--window-page) drawer:px-4 drawer:pb-3 drawer:pt-0">
          {coversTheBot && <BotAvatar bot={asItWillLook} size={56} animated={false} />}
          <TabList
            className="drawer:me-auto"
            label={t("botPanel.avatar.edit")}
            tabs={[{ value: "bot", label: t("botPanel.avatar.tabBot") }, { value: "upload", label: t("botPanel.avatar.tabUpload") }]}
          />
          {ownPicture && (
            <Button look="quiet" size="row" data-avatar-remove onClick={removePicture}>
              {t("botPanel.avatar.remove")}
            </Button>
          )}
        </div>
        <div className="p-3 drawer:p-0">
          <TabPanel value="bot" className="flex flex-col gap-3">
              <div className={PART_NAME}>{t("botPanel.avatar.colour")}</div>
              <div aria-label={t("botPanel.avatar.colors")} className="mx-auto flex w-[232px] flex-wrap justify-center gap-2 py-1 drawer:w-[260px] drawer:py-2">
                {PICKER_COLORS.map((color) => (
                  <Pressable
                    key={color}
                    aria-pressed={bot.color === color}
                    aria-label={t("botPanel.avatar.colorNamed", { color: t(TAKO_COLOR_LABEL[color]) })}
                    title={t(TAKO_COLOR_LABEL[color])}
                    onClick={() => onPatch({ color })} className="flex size-8 items-center justify-center rounded-full">
                    <span
                      className={cn("size-6 rounded-full", bot.color === color && "outline-2 outline-offset-2 outline-ink")}
                      style={{ background: colorSwatch(color) }}
                    />
                  </Pressable>
                ))}
              </div>
              <div className={PART_NAME}>{t("botPanel.avatar.body")}</div>
              <BodyGrid color={bot.color} faceColor={bot.mascotFaceColor} selected={ownPicture ? picked.takoBody ? takoBodyId(picked.takoBody) : null : takoBodyId(bot.takoBody)} onPick={(takoBody) => pick({ takoBody })} />
              <div className={PART_NAME}>{t("botPanel.avatar.item")}</div>
              <LookGrid color={bot.color} faceColor={bot.mascotFaceColor} selected={ownPicture ? picked.look ? takoLookId(picked.look) : null : takoLookId(bot.look)} onPick={(look) => pick({ look })} />
              {ownPicture && (
                <div className={cn("sticky bottom-0 z-1 -mx-3 -mb-3 grid grid-cols-2 gap-2 border-t-[0.5px] border-ink/10 bg-(--popup-surface) p-3 drawer:border-0", DRAWER_STUCK_ACTIONS)}>
                  <Button className="drawer:hidden" onClick={onClose}>{t("common.cancel")}</Button>
                  <Button look="primary" data-avatar-set disabled={!isPicked} onClick={() => { onPatch({ ...picked, ...NO_PICTURE_PATCH }); onClose(); }}>{t("botPanel.avatar.set")}</Button>
                </div>
              )}
          </TabPanel>
          <TabPanel value="upload">
          {photo ? (
            <PictureCrop
              threadId={bot.threadId}
              photo={photo}
              onFrame={(framing) => setPhoto({ ...photo, framing })}
              onRestart={() => { openTab("upload"); cardRef.current?.focus(); }}
              onStored={(avatarUrl) => { onPatch({ ...NO_PICTURE_PATCH, avatarUrl, avatarCrop: "circle" }); onClose(); }}
            />
          ) : <PictureDrop problem={problem} onFile={(file) => void openFile(file)} />}
          </TabPanel>
        </div>
      </Tabs>
    </div>
  );
}

function PictureDrop({ problem, onFile }: { problem: LocaleKey | null; onFile: (file: File) => void }) {
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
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
        className={cn("flex min-h-0 flex-1 flex-col items-center justify-center gap-2.5 rounded-field text-lead text-ink-secondary", !phone && "border border-dashed", over ? "border-accent bg-ink/[0.06]" : "border-ink/24")}
      >
        {!phone && <><span>{t("botPanel.avatar.dropHere")}</span><span className="text-label text-ink-tertiary">{t("botPanel.avatar.or")}</span></>}
        <Button onClick={() => picker.current?.click()}>{t(phone ? "botPanel.avatar.choose" : "botPanel.avatar.browse")}</Button>
        <input ref={picker} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={(event) => {
          const file = event.target.files?.[0];
          event.currentTarget.value = "";
          if (file) onFile(file);
        }} />
      </div>
      {problem && <Problem at="inline" className="text-center">{t(problem)}</Problem>}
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
    <div className="mx-auto flex max-w-[300px] flex-col gap-3.5 pb-4 pt-1 drawer:max-w-none drawer:pb-0">
      <PhotoStep {...photo} onFrame={onFrame} problem={failed ? "settings.profile.saveError" : null} />
      <div className={cn("grid grid-cols-2 gap-2", DRAWER_STUCK_ACTIONS)}>
        <Button disabled={saving} onClick={onRestart}>{t("botPanel.avatar.chooseAnother")}</Button>
        <Button look="primary" busy={saving} busyLabel={t("settings.profile.saving")} data-avatar-set onClick={() => void save()}>{t("botPanel.avatar.set")}</Button>
      </div>
    </div>
  );
}
