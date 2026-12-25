import type { Bot } from "@/state/store";
import type { CallLink } from "@/lib/call/link";

/** What the gear on a call's bar opens: speed, voice, language and the service on the line. */
export function CallGear(_call: { bot: Bot; link: CallLink }) {
  return null;
}
