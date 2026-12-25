export const LIST_CHANGED_FRAME = "list.changed";

export type ChangedList =
  | "logins" | "saved-secrets" | "contacts" | "memory" | "files" | "usage" | "sign-ins" | "phones" | "mailboxes"
  | "bot-api" | "allowed-commands" | "chat-apps" | "connected-apps" | "bot-desktops" | "computer-permissions" | "settings";
