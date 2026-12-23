import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { phoneApp } from "@/lib/store-app";
import { api, useStore, type ConfigStatus } from "@/state/store";
import type { LocaleKey } from "@/locales";
import { AVATAR_ZOOM_MAX, AVATAR_ZOOM_MIN } from "../../../../packages/shared/bot-avatar";
import { isProfileEmail, PROFILE_EMAIL_MAX, PROFILE_NAME_MAX } from "../../../../packages/shared/person-profile";
import { Camera, Minus, Plus } from "../icons";
import { askConfirm } from "./ConfirmDialog";
import { FormDialog, FormField } from "./ListRows";
import { usePictureDrag } from "./picture-drag";
import { framingOnPicture, keptSquare, openProfilePhoto, storeProfilePhoto, UNTOUCHED_FRAMING, type PhotoFraming, type ProfilePhoto } from "./profile-photo";
import { personFace, ProfileFace, profileInitials } from "./SidebarProfileMenu";
import { textAreaCls, textFieldCls } from "./ui/GrokDialog";

const ABOUT_ME_MAX = 24_000;
const FACE_SIZE = 96;
/** How much of the photo step's square stage the round window spans. */
const STAGE_WINDOW = 0.93;
const ZOOM_BUTTON_STEP = 0.2;

type Profile = NonNullable<ConfigStatus["profile"]>;
type TextField = "name" | "email" | "aboutMe";

/** The picture laid out in a square box so that the kept square fills `span` of it, centred. */
function FramedPicture({ picture, framing, span }: ProfilePhoto & { span: number }) {
  const { left, top, side } = keptSquare(picture, framing);
  const percent = (pixels: number) => (pixels / side) * span * 100;
  const inset = (1 - span) * 50;
  return (
    <img src={picture.src} alt="" draggable={false} className="pointer-events-none absolute max-w-none"
      style={{ width: `${percent(picture.naturalWidth)}%`, height: `${percent(picture.naturalHeight)}%`, left: `${inset - percent(left)}%`, top: `${inset - percent(top)}%` }} />
  );
}

function PhotoStep({ picture, framing, onFrame }: ProfilePhoto & { onFrame: (framing: PhotoFraming) => void }) {
  const frame = (next: PhotoFraming) => onFrame(framingOnPicture(picture, next));
  const { side } = keptSquare(picture, framing);
  const zoomBy = (step: number) => frame({ ...framing, zoom: framing.zoom + step });
  const drag = usePictureDrag({
    focus: framing,
    onMove: (from, dragged) => frame({
      ...framing,
      x: from.x - (dragged.x / STAGE_WINDOW) * (side / picture.naturalWidth),
      y: from.y - (dragged.y / STAGE_WINDOW) * (side / picture.naturalHeight),
    }),
    onZoomBy: zoomBy,
  });
  const zoomButtonCls = "relative flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-secondary enabled:hover:text-ink focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-default disabled:opacity-40 before:absolute before:-inset-2.5";
  return (
    <div className="mx-auto flex w-full max-w-[300px] flex-col gap-3.5">
      <div {...drag} data-photo-stage="" className="relative aspect-square w-full cursor-grab touch-none select-none overflow-hidden rounded-[12px] bg-inset active:cursor-grabbing">
        <FramedPicture picture={picture} framing={framing} span={STAGE_WINDOW} />
        <div aria-hidden="true" style={{ inset: `${(1 - STAGE_WINDOW) * 50}%` }}
          className="pointer-events-none absolute rounded-full shadow-[0_0_0_1.5px_rgb(255_255_255/0.85),0_0_0_300px_color-mix(in_srgb,var(--color-app)_72%,transparent)]" />
      </div>
      <div className="flex items-center gap-1.5">
        <button type="button" aria-label={t("mermaid.zoomOut")} disabled={framing.zoom <= AVATAR_ZOOM_MIN} onClick={() => zoomBy(-ZOOM_BUTTON_STEP)} className={zoomButtonCls}><Minus size={16} aria-hidden="true" /></button>
        <input type="range" autoFocus aria-label={t("settings.profile.avatar.zoom")} aria-valuetext={`${Math.round(framing.zoom * 100)}%`}
          min={AVATAR_ZOOM_MIN} max={AVATAR_ZOOM_MAX} step={0.01} value={framing.zoom}
          onChange={(event) => frame({ ...framing, zoom: Number(event.target.value) })}
          className="min-w-0 flex-1 cursor-pointer accent-ink [color-scheme:var(--code-color-scheme)]" />
        <button type="button" aria-label={t("mermaid.zoomIn")} disabled={framing.zoom >= AVATAR_ZOOM_MAX} onClick={() => zoomBy(ZOOM_BUTTON_STEP)} className={zoomButtonCls}><Plus size={16} aria-hidden="true" /></button>
      </div>
      <p className="m-0 text-center text-[12px] leading-4 text-ink-secondary">{t("settings.profile.avatar.dragHint")}</p>
    </div>
  );
}

function PhotoPicker({ saved, chosen, onPick, onRemove, problem }: {
  saved: Partial<Profile> | undefined;
  chosen: ProfilePhoto | undefined;
  onPick: (file: File) => void;
  onRemove: () => void;
  problem: LocaleKey | null;
}) {
  return (
    <div className="flex flex-col items-center gap-2 pb-1.5 pt-1">
      <label className="relative cursor-pointer rounded-full has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus">
        {chosen
          ? <span className="relative block overflow-hidden rounded-full" style={{ width: FACE_SIZE, height: FACE_SIZE }}><FramedPicture {...chosen} span={1} /></span>
          : <ProfileFace face={personFace(saved)} initials={profileInitials(saved)} size={FACE_SIZE} />}
        <span aria-hidden="true" className={cn("absolute -bottom-0.5 -right-0.5 flex size-8 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--color-ink)_12%,var(--color-app))] text-ink ring-3", phoneApp() ? "ring-(--m-sheet-page)" : "ring-app")}><Camera size={16} /></span>
        <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" aria-label={t("settings.profile.avatar.choose")} className="sr-only" onChange={(event) => {
          const file = event.target.files?.[0];
          event.currentTarget.value = "";
          if (file) onPick(file);
        }} />
      </label>
      {(chosen || saved?.avatarUrl) && (
        <button type="button" onClick={onRemove} className="relative h-6 cursor-pointer rounded-full px-2 before:absolute before:-inset-y-2.5 before:inset-x-0 text-[12px] leading-4 text-ink-secondary hover:text-ink focus-visible:outline-2 focus-visible:outline-focus">{t("settings.profile.avatar.remove")}</button>
      )}
      {problem && <p role="alert" className="m-0 text-center text-[12px] leading-4 text-danger">{t(problem)}</p>}
    </div>
  );
}

export interface ProfileForm {
  title: string;
  body: ReactNode;
  error: string | null;
  submitLabel: string;
  canSubmit: boolean;
  saving: boolean;
  submit: () => void;
  /** Cancel, Escape, back, a press outside: out of the photo step, or out of the form, asking first when edits would be lost. */
  leave: () => void;
  /** Leaving now would lose something, so it has to go through `leave`. */
  holds: boolean;
}

/** "About you", for the window on the computer and the page in the phone app: what it shows, and one save for all of it. */
export function useProfileForm(onClose: () => void): ProfileForm {
  const { state, dispatch } = useStore();
  const saved = state.config?.profile;
  const [texts, setTexts] = useState<Partial<Record<TextField, string>>>({});
  const [photo, setPhoto] = useState<ProfilePhoto | "removed" | undefined>();
  const [adjusting, setAdjusting] = useState<ProfilePhoto | null>(null);
  const [photoProblem, setPhotoProblem] = useState<LocaleKey | null>(null);
  const [emailLeft, setEmailLeft] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const emailErrorId = useId();

  const opened = useRef<string[]>([]);
  useEffect(() => {
    const urls = opened.current;
    return () => { for (const url of urls) URL.revokeObjectURL(url); };
  }, []);

  const shown = (field: TextField) => texts[field] ?? saved?.[field] ?? "";
  const edit = (field: TextField, value: string) => setTexts((current) => ({ ...current, [field]: value === (saved?.[field] ?? "") ? undefined : value }));
  const typed = { name: texts.name?.trim(), email: texts.email?.trim().toLowerCase(), aboutMe: texts.aboutMe };
  const changed = photo !== undefined || (["name", "email", "aboutMe"] as const).some((field) => typed[field] !== undefined && typed[field] !== (saved?.[field] ?? ""));
  const emailOk = isProfileEmail(shown("email"));

  const pick = async (file: File) => {
    setPhotoProblem(null);
    const picture = await openProfilePhoto(file);
    if (typeof picture === "string") return setPhotoProblem(picture);
    opened.current.push(picture.src);
    setAdjusting({ picture, framing: UNTOUCHED_FRAMING });
  };
  const removePhoto = () => {
    setPhotoProblem(null);
    setPhoto(saved?.avatarUrl ? "removed" : undefined);
  };
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const avatarUrl = photo === "removed" ? "" : photo && await storeProfilePhoto(photo);
      const { profile } = await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ profile: { ...typed, avatarUrl } }), timeoutMs: 10_000 });
      dispatch({ type: "profileSaved", profile: { ...profile, avatarUrl: profile?.avatarUrl } });
      onClose();
    } catch {
      setError(t("settings.profile.saveError"));
      setSaving(false);
    }
  };
  const leave = async () => {
    if (saving) return;
    if (adjusting) return setAdjusting(null);
    if (changed && !await askConfirm({ title: t("settings.profile.discard.title"), confirmLabel: t("settings.profile.discard.confirm"), cancelLabel: t("side.unsaved.keep") })) return;
    onClose();
  };

  if (adjusting) {
    return {
      title: t("settings.profile.avatar.cropTitle"),
      body: <PhotoStep {...adjusting} onFrame={(framing) => setAdjusting({ ...adjusting, framing })} />,
      error: null,
      submitLabel: t("settings.profile.avatar.use"),
      canSubmit: true,
      saving: false,
      submit: () => { setPhoto(adjusting); setAdjusting(null); },
      leave: () => void leave(),
      holds: true,
    };
  }

  const phone = phoneApp();
  const fieldCls = cn(textFieldCls, "px-[11px]", phone && "h-11 text-[16px]");
  const emailInvalid = emailLeft && !emailOk;
  return {
    title: t("settings.w6.group.aboutYou"),
    body: (
      <div className="flex flex-col gap-3.5">
        <PhotoPicker saved={photo === "removed" ? { ...saved, avatarUrl: undefined } : saved} chosen={photo === "removed" ? undefined : photo}
          onPick={(file) => void pick(file)} onRemove={removePhoto} problem={photoProblem} />
        <FormField label={t("settings.profile.nameLabel")}>
          <input type="text" autoComplete="name" maxLength={PROFILE_NAME_MAX} value={shown("name")} onChange={(event) => edit("name", event.target.value)} placeholder="Alex" className={fieldCls} />
        </FormField>
        <div className="flex flex-col gap-1">
          <FormField label={t("phone.signIn.email")}>
            <input type="text" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={PROFILE_EMAIL_MAX} value={shown("email")}
              onChange={(event) => edit("email", event.target.value)} onBlur={() => setEmailLeft(true)}
              aria-invalid={emailInvalid || undefined} aria-describedby={emailInvalid ? emailErrorId : undefined} placeholder="you@example.com" className={fieldCls} />
          </FormField>
          {emailInvalid && <p id={emailErrorId} role="alert" className="m-0 px-3 text-[12px] leading-4 text-danger">{t("settings.profile.emailShape")}</p>}
        </div>
        <FormField label={t("settings.profile.forBots")}>
          <textarea maxLength={ABOUT_ME_MAX} value={shown("aboutMe")} onChange={(event) => edit("aboutMe", event.target.value)} placeholder={t("settings.profile.forBots.example")}
            className={cn(textAreaCls, "max-h-[240px] min-h-[118px] px-[11px] leading-[19px] [field-sizing:content]", phone && "text-[16px] leading-[22px]")} />
        </FormField>
      </div>
    ),
    error,
    submitLabel: t(saving ? "settings.profile.saving" : "common.save"),
    canSubmit: changed && emailOk && !saving,
    saving,
    submit: () => void save(),
    leave: () => void leave(),
    holds: changed || saving,
  };
}

export function ProfileDialog({ onClose }: { onClose: () => void }) {
  const form = useProfileForm(onClose);
  return (
    <FormDialog data-panel-modal="profile" title={form.title} width={440} saveLabel={form.submitLabel} canSave={form.canSubmit} busy={form.saving} error={form.error} onSave={form.submit} onClose={form.leave}>
      {form.body}
    </FormDialog>
  );
}
