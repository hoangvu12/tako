import { savedChoice } from "./saved-choice";

export const NOTIFICATION_SOUNDS_KEY = "tako-notification-sounds";
export const FINISHED_NOTIFICATIONS_KEY = "tako-finished-notifications";

const isOn = (saved: string | null | undefined) => saved !== "0";
const written = (enabled: boolean) => (enabled ? "1" : "0");
const sounds = savedChoice(NOTIFICATION_SOUNDS_KEY, isOn, written);
const finished = savedChoice(FINISHED_NOTIFICATIONS_KEY, isOn, written);

export const notificationSoundsEnabled = sounds.read;
export const setNotificationSounds = sounds.save;
export const useNotificationSounds = (): boolean => sounds.useChoice(() => true);
export const finishedNotificationsEnabled = finished.read;
export const setFinishedNotifications = finished.save;
export const useFinishedNotifications = (): boolean => finished.useChoice(() => true);
