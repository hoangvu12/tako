// The one quiet line a place's page shows in the desktop app when that place's server is older than the app: the page
// already hides what the server cannot answer, and this says why, once per server and app version.
import { useState } from "react";

import { localDesktopPage } from "@/components/organisms/onboarding/WelcomeGate";
import { useUpdateCheck } from "@/state/server-data/updates";
import { appVersion } from "./app-links";
import { copyText } from "./copy-text";
import { t } from "./i18n";
import { serverBehind, useServerCompat } from "./server-compat";
import type { ServerUpdateCheck } from "./server-update";
import { savedHere } from "@/lib/saved";

export interface ServerBehindHint { text: string; action?: { label: string; onClick: () => void }; seen: () => void }

const seenKey = () => `tako-server-behind:${location.origin}:${appVersion()}` as const;

/** What the hint says for a server whose update check answered `check` (null: it did not); null for no hint at all. */
export function serverBehindHint(check: ServerUpdateCheck | null, copy: (text: string) => void): Omit<ServerBehindHint, "seen"> | null {
  if (check?.install === "desktop") return null;
  const command = check?.command?.trim();
  return { text: t("notices.serverBehind"), ...(command ? { action: { label: t("notices.serverBehind.copy"), onClick: () => copy(command) } } : {}) };
}

export function useServerBehindHint(): ServerBehindHint | null {
  const compat = useServerCompat();
  const placePage = window.takoDesktop !== undefined && !localDesktopPage();
  const behind = placePage && serverBehind(compat);
  const [done, setDone] = useState(() => { try { return savedHere().getItem(seenKey()) === "1"; } catch { return false; } });
  const { value: check, failed } = useUpdateCheck(behind && !done);
  const hint = check || failed ? serverBehindHint(check, (text) => void copyText(text)) : null;
  if (!behind || done || !hint) return null;
  return { ...hint, seen: () => { try { savedHere().setItem(seenKey(), "1"); } catch {} setDone(true); } };
}
