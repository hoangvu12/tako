import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { phoneApp } from "@/lib/store-app";
import { api, useStore, type ConfigStatus } from "@/state/store";
import type { LocaleKey } from "@/locales";
import { isProfileEmail, PROFILE_EMAIL_MAX, PROFILE_NAME_MAX } from "../../../../../../packages/shared/person-profile";
import { Camera } from "@/icons";
import { askConfirm } from "@/components/molecules/ConfirmDialog";
import { FormDialog, FormField } from "@/components/molecules/ListRows";
import { FramedPicture, PhotoStep } from "@/components/molecules/PhotoStep";
import { openProfilePhoto, storeProfilePhoto, UNTOUCHED_FRAMING, type ProfilePhoto } from "@/components/molecules/profile-photo";
import { personFace, ProfileFace, profileInitials } from "@/components/organisms/sidebar/SidebarProfileMenu";
import { textAreaCls, textFieldCls } from "@/components/molecules/GrokDialog";

const ABOUT_ME_MAX = 24_000;
const FACE_SIZE = 96;

type Profile = NonNullable<ConfigStatus["profile"]>;
type TextField = "name" | "email" | "aboutMe";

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
  leave: () => void;
  holds: boolean;
}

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
  const fieldCls = cn(textFieldCls, phone && "h-11 text-[16px]");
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
          {emailInvalid && <p id={emailErrorId} role="alert" className="m-0 px-2.5 text-[12px] leading-4 text-danger">{t("settings.profile.emailShape")}</p>}
        </div>
        <FormField label={t("settings.profile.forBots")}>
          <textarea maxLength={ABOUT_ME_MAX} value={shown("aboutMe")} onChange={(event) => edit("aboutMe", event.target.value)} placeholder={t("settings.profile.forBots.example")}
            className={cn(textAreaCls, "max-h-[240px] min-h-[118px] [field-sizing:content]", phone && "text-[16px] leading-[22px]")} />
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
    <FormDialog data-panel-modal="profile" title={form.title} width={440} saveLabel={form.saving ? t("common.save") : form.submitLabel} busyLabel={t("settings.profile.saving")} canSave={form.canSubmit} busy={form.saving} error={form.error} onSave={form.submit} onClose={form.leave}>
      {form.body}
    </FormDialog>
  );
}
