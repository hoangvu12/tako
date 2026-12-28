import { readFileSync } from "node:fs";

type Lists = Record<"reads" | "writes", readonly string[]>;
const listed = (file: string): Lists => JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8"));
export const NOT_MOVED = listed("not-moved.json");
export const DATA_LAYER = "apps/web/src/state/server-data/**";

export const REVIEWED: Readonly<Record<string, readonly string[]>> = {
  "carries every request, so the data layer stands on it": [
    "apps/web/src/state/api.ts",
    "apps/web/src/lib/device-api.ts",
    "apps/web/src/lib/other-device.ts",
    "apps/web/src/components/bot-settings/BotEditorContext.tsx",
    "apps/web/src/lib/cloud-power.ts",
    "apps/web/src/lib/live-events.ts",
    "apps/web/src/mobile/cleartext.ts",
    "apps/web/src/mobile/transport/native-abort.ts",
    "apps/web/src/mobile/transport/transport.ts",
    "apps/mobile/src/native-platform.ts",
  ],
  "fills the shared page state, the one owner of what it holds": [
    "apps/web/src/state/store.tsx",
    "apps/web/src/state/boot-reads.ts",
    "apps/web/src/state/startup-reads.ts",
    "apps/web/src/state/inbox.ts",
    "apps/web/src/state/transcript-cache.ts",
    "apps/web/src/state/use-selected-transcript.ts",
    "apps/web/src/lib/focus-message.ts",
    "apps/web/src/lib/owner-record.ts",
    "apps/web/src/mobile/refresh.ts",
  ],
  "copies the person's saved choices between this page and the server, and every view shows the saved copy": [
    "apps/web/src/lib/synced-prefs.ts",
  ],
  "runs before the page knows its server or its person, or keeps the phone's link to them": [
    "apps/web/src/components/WorkspaceBackupRecovery.tsx",
    "apps/web/src/lib/server-compat.ts",
    "apps/web/src/lib/session.ts",
    "apps/web/src/lib/phone-pairing.ts",
    "apps/web/src/mobile/connection/ask-place.ts",
    "apps/web/src/mobile/connection/connections.ts",
    "apps/web/src/mobile/connection/learn-routes.ts",
    "apps/web/src/mobile/connection/pair.ts",
    "apps/web/src/mobile/connection/presence.ts",
    "apps/web/src/mobile/connection/push.ts",
    "apps/web/src/mobile/connection/remove-place.ts",
    "apps/web/src/pair/PairPage.tsx",
    "apps/web/src/lib/desktop-presence.ts",
  ],
  "never remembered: sign-in progress or the right to control a computer": [
    "apps/web/src/components/ClaudeSignIn.tsx",
    "apps/web/src/components/DeviceSignIn.tsx",
    "apps/web/src/components/SignInTakeover.tsx",
    "apps/web/src/components/SignInScreen.tsx",
    "apps/web/src/lib/app-sign-in.ts",
    "apps/web/src/components/computer-takeover.ts",
  ],
  "a key to seal with, kept until the server offers a newer one or the page goes to another server": [
    "apps/web/src/lib/sealed-send.ts",
  ],
  "a stream, a call, an upload or a file's bytes": [
    "apps/web/src/components/AttachmentPreview.tsx",
    "apps/web/src/components/ImagePreviewDialog.tsx",
    "apps/web/src/components/cards/map/ground.ts",
    "apps/web/src/components/designs/renderer.ts",
    "apps/web/src/components/device-screen/screen-stream.ts",
    "apps/web/src/lib/call/direct.ts",
    "apps/web/src/lib/call/link.ts",
    "apps/web/src/lib/composer-attachments.ts",
    "apps/web/src/lib/desktop-connection.ts",
    "apps/web/src/lib/fish-speech.ts",
    "apps/web/src/lib/screen-direct.ts",
    "apps/web/src/lib/tts/index.ts",
    "apps/web/src/lib/upload-request.ts",
    "apps/web/src/mobile/notification-avatars.ts",
    "apps/web/src/mobile/viewers/ImageViewer.tsx",
  ],
};

const ASK_THROUGH_THE_LAYER = "A page reads through useRead() and writes through a named action, both in apps/web/src/state/server-data/. A stream, a download or an answer that may never be remembered takes a line with its reason in REVIEWED, scripts/server-data/rule.ts.";
const raw = (group: string[], importNames: string[]) => ({ group, importNames, allowTypeImports: true, message: ASK_THROUGH_THE_LAYER });

export const RAW_GLOBALS = [{ name: "fetch", message: ASK_THROUGH_THE_LAYER }];
export const RAW_PROPERTIES = ["window", "globalThis", "self"].map((object) => ({ object, property: "fetch", message: ASK_THROUGH_THE_LAYER }));
export const RAW_IMPORTS = [
  raw(["@/state/api", "**/state/api", "./api", "../api"], ["api", "answerOf"]),
  raw(["@/state/store", "**/state/store", "./store"], ["api"]),
  raw(["@/lib/device-api", "**/device-api"], ["apiOf", "readDeviceInstances"]),
  raw(["@/lib/other-device", "**/other-device"], ["useDeviceApi"]),
  raw(["**/BotEditorContext"], ["useBotEditor", "BotEditorContext"]),
];
export const LAYER_INSIDES = {
  group: ["@tanstack/react-query", "**/server-data/kept-answers", "**/server-data/changes"],
  allowTypeImports: true,
  message: "Only apps/web/src/state/server-data/ holds and sends answers: import a named read or action from the file there that owns it.",
};
