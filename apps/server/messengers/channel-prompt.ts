import { MESSENGER_LABELS, type MessengerPlatform } from "../../../packages/shared/messengers.ts";

const BARE_LINK: Record<MessengerPlatform, string> = { telegram: "", discord: ", a bare link in <>" };

export const chatAppStyle = (app: MessengerPlatform): string => `write short, no tables or headers${BARE_LINK[app]}, no passwords or keys: your person finds those in Takodachi`;

export function groupPrompt(app: MessengerPlatform | undefined): string {
  return app ? ` This is a ${MESSENGER_LABELS[app]} group: answer what people there ask you. Everybody in it reads what you write, so leave your person's private things out unless they said it's fine; ${chatAppStyle(app)}.` : "";
}
