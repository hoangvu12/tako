import { useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import {
  setFinishedNotifications,
  setNotificationSounds,
  useFinishedNotifications,
  useNotificationSounds,
} from "@/lib/notification-preferences";
import { requestNotificationPermission } from "@/lib/notify";
import { chooseSound, chosenSound, play, UI_SOUND_NAMES, type UiSoundName } from "@/lib/ui-sounds";
import type { LocaleKey } from "@/locales";
import { SettingRow, Switch } from "./SettingsPrimitives";
import { SettingsSelect } from "./SettingsSelect";

export function NotificationRows() {
  const [permission, setPermission] = useNotificationPermission();
  return (
    <>
      <DeviceNotificationsRow permission={permission} onPermission={setPermission} />
      <NotificationSoundRow silenced={soundsSilenced(permission)} />
    </>
  );
}

const currentPermission = (): NotificationPermission => (typeof Notification !== "undefined" ? Notification.permission : "default");

/** The ping plays with a system notification, so where this device may show them but has not been allowed to, it never
 * plays. */
export function soundsSilenced(permission: NotificationPermission): boolean {
  return typeof Notification !== "undefined" && permission !== "granted";
}

/** The site permission, read again when the window comes back: the person may change it elsewhere. */
function useNotificationPermission() {
  const [permission, setPermission] = useState(currentPermission);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") setPermission(currentPermission());
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return [permission, setPermission] as const;
}

/** A browser shows nothing until it is asked from a click. */
export function DeviceNotificationsRow({ permission, onPermission }: { permission: NotificationPermission; onPermission: (next: NotificationPermission) => void }) {
  const enabled = useFinishedNotifications();
  if (typeof Notification === "undefined") return null;

  const blocked = permission === "denied";
  const toggle = async () => {
    if (permission === "granted") return setFinishedNotifications(!enabled);
    const next = await requestNotificationPermission();
    if (!next) return;
    onPermission(next);
    if (next === "granted") setFinishedNotifications(true);
  };

  return (
    <SettingRow
      icon="bell"
      title={t("settings.deviceNotifications.title")}
      subtitle={t(blocked ? "settings.deviceNotifications.blocked" : "settings.deviceNotifications.hint")}
    >
      <Switch
        checked={permission === "granted" && enabled}
        disabled={blocked}
        aria-label={t("settings.deviceNotifications.title")}
        onClick={() => void toggle()}
      />
    </SettingRow>
  );
}

const SOUND_LABELS: Record<UiSoundName, LocaleKey> = {
  "open-blip": "settings.notificationSound.openBlip",
  tick: "settings.notificationSound.tick",
  "double-tick": "settings.notificationSound.doubleTick",
  "chime-a": "settings.notificationSound.chimeA",
  "chime-b": "settings.notificationSound.chimeB",
};

const NO_SOUND = "none";

function NotificationSoundRow({ silenced }: { silenced: boolean }) {
  const enabled = useNotificationSounds();
  const [sound, setSound] = useState<UiSoundName>(chosenSound);
  return (
    <SettingRow icon="volume" title={t("settings.notificationSound.title")} subtitle={silenced ? t("settings.notificationSound.needsNotifications") : undefined}>
      <SettingsSelect
        value={enabled ? sound : NO_SOUND}
        disabled={silenced}
        aria-label={t("settings.notificationSound.title")}
        options={[{ value: NO_SOUND, label: t("settings.notificationSound.none") }, ...UI_SOUND_NAMES.map((name) => ({ value: name, label: t(SOUND_LABELS[name]) }))]}
        onChange={(event) => {
          const name = UI_SOUND_NAMES.find((candidate) => candidate === event.target.value);
          setNotificationSounds(name !== undefined);
          if (!name) return;
          chooseSound(name);
          setSound(name);
          play(name);
        }}
      />
    </SettingRow>
  );
}
