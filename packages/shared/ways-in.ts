import type { PlaceId } from "./app-places.ts";

export const PLACES_WITHOUT_LINK = {
  "approval-card": "Approval card in the chat",
  "secret-card": "Secret card in the chat",
  "sign-in-card": "Sign-in card in the chat",
  "connect-card": "Connect card in the chat",
  "job-offer-card": "Skip / Start card in the chat",
  "weather-card": "Weather card in the chat: °F or °C",
  "phone-secret-card": "Phone app: secret card",
  "phone-bot-desktop": "Phone app: the bot's desktop",
  "phone-share": "Phone app: Share on a chat, a file or a picture",
  "browser-panel": "Browser panel",
  "browser-take-control": "Browser bar: Take control",
  "computer-take-control": "Computer panel: Take control",
  "computer-live-desktop": "Computer panel: Open live desktop",
  "thread-refresh-permissions": "Thread row menu: Refresh permissions",
  "thread-approval-control": "Thread approval control",
  "message-to-the-bot": "The person's own message to the bot",
  "message-box": "The message box in the chat",
  "call-button": "Call button in the chat",
  "device-screens": "Screens on the right side of the chat",
  "call-bar": "Voice picker on the call bar, during a call",
  "bot-voice": "Bot details on the right side of the chat: Voice chat",
  "panel-edge": "The edge of the panel or message box, dragged",
  "sidebar": "The sidebar: drag a bot, fold a section",
  "dock": "The bot dock: drag a bot",
  "right-side-tabs": "The tabs on the right side of the chat",
  "review-learnings": "Review learnings, a row on the bot's Details tab that opens on the right side of the chat",
  "zoom-keys": "View menu: Zoom in, Zoom out, Actual size",
  "places-page": "The page of places the desktop app shows while this computer has no bots",
  "phone-settings": "Phone app: Settings, This phone",
  "phone-notifications": "Phone app: Settings, Notifications",
  "phone-home": "Phone app: fold a section on the home page",
  "chat-app-chat": "The chat with the bot in Telegram or Discord",
  "server-not-answering": "The page the desktop app shows while its server isn't answering",
  "server-terminal": "A terminal on the computer the server runs on",
} as const;

export type DoneIn = { place: PlaceId; press?: string } | { spot: keyof typeof PLACES_WITHOUT_LINK };

export type Answer =
  | { action: string }
  | { tool: string }
  | { person: DoneIn; why: string }
  | { notAPersons: string };

export const DOORS = {
  api: "server addresses under /api/",
  "other-addresses": "server addresses outside /api/",
  desktop: "functions the desktop app gives its page",
  saved: "choices the page saves",
  phone: "functions the phone app gives its page",
  live: "live connections",
  "desktop-shell": "the desktop app's menus and small windows",
  typed: "typed commands",
} as const;

export type Door = keyof typeof DOORS;
