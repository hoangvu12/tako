import type { Answer } from "../../../../packages/shared/ways-in.ts";
import { pageAndPhoneSources } from "./page-sources.ts";
import { phoneFunctions } from "./phone-functions.ts";
import { iPhoneWays } from "./read-phone-native.ts";

export const phoneWays = (): string[] => [...phoneFunctions(pageAndPhoneSources()), ...iPhoneWays()];

const each = (at: string, answer: Answer, ...names: string[]): Record<string, Answer> => Object.fromEntries(names.map((name) => [`${at}.${name}`, answer]));

const LINKING: Answer = { person: { place: "workspaces" }, why: "points the phone's camera at the code that links it" };
const TALKING: Answer = { person: { spot: "message-to-the-bot" }, why: "the person's own voice" };
const PICKING: Answer = { person: { spot: "message-to-the-bot" }, why: "the person picks what of their own to send" };
const PERSONS_MESSAGE: Answer = { person: { spot: "message-to-the-bot" }, why: "the person's own words to a bot" };
const SHARING: Answer = { person: { spot: "phone-share" }, why: "the person picks the app on their phone that gets it" };
const CLIPBOARD: Answer = { person: { spot: "phone-bot-desktop" }, why: "the phone's own clipboard, between the person and a screen they control" };
const NOTIFICATIONS: Answer = { person: { place: "notifications" }, why: "the phone asks the person itself before an app may notify" };

const SAVED: Answer = { notAPersons: "reads or keeps a name of the saved list, which has its own answer there" };
const DRAWING: Answer = { notAPersons: "draws the page in the phone's own style; what a press does goes through the server or another function here" };
const PHONE_TELLS: Answer = { notAPersons: "the phone tells the page something happened" };

export const PHONE_ANSWERS: Readonly<Record<string, Answer>> = {
  ...each("MobilePlatform", DRAWING, "haptic", "hideKeyboard", "keyboardMode", "setStatusBar", "setAppearance", "backAtRoot", "backGesture", "showMenu",
    "orientation.allowLandscape", "orientation.rotate"),
  ...each("MobilePlatform.chrome", DRAWING, "setBar", "onBarPress", "onPictureTaken", "onSearchChange", "onSearchCancel", "freeze", "thaw", "presentSheet",
    "resizeSheet", "dismissSheet", "onSheetDismissed", "beginPush", "commitPush", "cancelPush", "popPage", "finishPop", "resetPushStack", "onPagePopped"),
  ...each("MobilePlatform.controls", DRAWING, "place", "trigger", "remove", "onChange"),
  ...each("MobilePlatform.dialogs", DRAWING, "alert", "form", "dismissForm"),
  ...each("MobilePlatform.glass", DRAWING, "update", "setText", "clearText", "setAvatar", "focus", "blur", "clear", "slide", "glyphs", "flight", "endFlight",
    "shiftFlight", "planFlight", "dropFlight", "answerSend", "home", "takeover", "swipeReply", "pullRefresh", "viewer", "pill", "onEvent"),
  ...each("MobilePlatform.menu", DRAWING, "arm", "disarm", "resolve", "onEvent"),

  ...each("MobilePlatform", PHONE_TELLS, "onKeyboard", "onBack", "onBackGesture", "onAppUrl", "onResume", "onPause", "onNetworkChange", "onNotificationOpen",
    "onPushReceived", "turnActivity.onToken", "turnActivity.onStartToken"),
  ...each("MobilePlatform", { notAPersons: "brings what a notification button or Siri asked; each kind has its own line" }, "onPhoneAction", "shortcuts.onAction"),
  ...each("MobilePlatform", { notAPersons: "the page asks the phone something and changes nothing" }, "deviceName", "launchOpens", "camera.permission",
    "pushPermission", "pushPreviewKey", "deliveredNotifications", "turnActivity.list", "turnActivity.lineKey"),

  ...each("MobilePlatform", SAVED, "prefs.get", "prefs.set", "prefs.remove", "prefs.keys", "secrets.get", "secrets.set", "secrets.remove"),
  ...each("MobilePlatform.legacySecrets", { notAPersons: "the start moves sign-ins kept under the app's first name, once" }, "keys", "get", "remove"),
  ...each("PhoneVoice", SAVED, "secrets.get", "secrets.set", "secrets.remove", "prefs.get", "prefs.set"),

  ...each("MobilePlatform", { notAPersons: "the page keeps notifications in step with what was read" }, "setViewingThread", "removeDeliveredNotifications", "setBadge"),
  ...each("MobilePlatform", { notAPersons: "the page keeps the bots' pictures for notifications in step" }, "cacheNotificationAvatars"),
  ...each("MobilePlatform.turnActivity", { notAPersons: "the page shows a running turn on the lock screen; the switch for it is dusk.mobile.liveActivity in the saved list" }, "start", "update", "end"),
  ...each("MobilePlatform.shortcuts", { notAPersons: "the page keeps Siri's list of bots in step" }, "setBots", "forget"),
  ...each("MobilePlatform", { notAPersons: "the page closes the sign-in page it opened once the sign-in is done" }, "closeBrowser"),
  ...each("MobilePlatform.camera", { notAPersons: "the page shows that a scanned code is being read" }, "start().busy"),
  ...each("PhoneVoice.voice", { notAPersons: "reads a bot's words aloud in a call or after Listen, and changes nothing" }, "speak", "stop"),

  ...each("MobilePlatform", LINKING, "scanQr", "camera.request", "camera.openSettings", "camera.start", "camera.start().stop", "camera.start().torch.set"),
  ...each("MobilePlatform", CLIPBOARD, "readClipboard", "writeClipboard"),
  ...each("MobilePlatform", SHARING, "share", "shareFile"),
  ...each("MobilePlatform", { person: { spot: "sign-in-card" }, why: "opens a web page on the phone, for the person to sign in or download there" }, "openExternal"),
  ...each("MobilePlatform", NOTIFICATIONS, "registerPush", "requestPushPermission", "openPushSettings"),
  ...each("PhoneVoice.speech", TALKING, "speechStart", "speechStop", "speechFinish", "onSpeechTranscript", "onSpeechEnd", "onSpeechLevel"),
  ...each("PhoneVoice", { person: { place: "voice" }, why: "the phone lets only the person turn its microphone on for an app" }, "openSettings"),
  ...each("NativeAttach", PICKING, "photos", "files", "camera"),

  "iPhone SendMessageIntent": PERSONS_MESSAGE,
  "iPhone StartCallIntent": TALKING,
  "iPhone OpenBotIntent": { action: "thread.open" },
  "iPhone ApproveAskIntent": { person: { spot: "approval-card" }, why: "only the person may allow what a bot asks for" },
  "iPhone CloseTurnActivityIntent": { notAPersons: "takes the card off the lock screen; the turn goes on" },

  "PhoneAction decide": { person: { spot: "approval-card" }, why: "only the person may allow what a bot asks for" },
  "PhoneAction reply": PERSONS_MESSAGE,
  "PhoneAction open": { action: "thread.open" },
  "ShortcutAction send": PERSONS_MESSAGE,
  "ShortcutAction share": PICKING,
  "ShortcutAction call": TALKING,
  "ShortcutAction open": { action: "thread.open" },
};
