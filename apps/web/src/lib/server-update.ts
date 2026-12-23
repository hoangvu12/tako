import { api } from "@/state/api";
import { compareVersions } from "../../../../packages/shared/update-guard";
import { appVersion } from "./app-links";
import { t } from "./i18n";

import type { UpdateCheck as ServerUpdateCheck } from "../../../../packages/shared/server-update";
export type { UpdateCheck as ServerUpdateCheck } from "../../../../packages/shared/server-update";

export type ServerUpdatePhase = "idle" | "checking" | "up-to-date" | "available" | "reload" | "error";

/**
 * What a finished check means for this page. A tab left open across a server update keeps running
 * the old bundle (the version About shows), so a current server alone doesn't make the page up to date. A reload only
 * helps a page older than its server: a server that names an older version would ask for a reload forever.
 */
export function serverCheckPhase(check: ServerUpdateCheck, bundle = appVersion(), appBuild = desktopAppBuild()): ServerUpdatePhase {
  if (check.available) return "available";
  if (check.install === "desktop" || check.install === "managed") return "up-to-date";
  // the desktop app shows its own build for every server: a reload brings back the same build, only the app's update helps
  if (appBuild && appBuild === bundle) return "up-to-date";
  return bundle !== "dev" && compareVersions(check.current, bundle) > 0 ? "reload" : "up-to-date";
}

/** the desktop app's version when this page runs inside it */
function desktopAppBuild(): string | null {
  return typeof window !== "undefined" ? window.duskDesktop?.app?.version ?? null : null;
}

const FOLLOW_EVERY_MS = 4000;
const FOLLOW_FOR_MS = 25 * 60_000;
const SILENT_FOR_MS = 120_000;

/** Follows a server that is updating itself. `onEnd` gets the check it finished with, or null when the server never
 * answered again. Returns the way to stop. */
export function followServerUpdate(target: ServerUpdateCheck, onEnd: (check: ServerUpdateCheck | null) => void): () => void {
  let active = true;
  let timer: ReturnType<typeof setTimeout>;
  let silentSince = 0;
  const deadline = Date.now() + FOLLOW_FOR_MS;
  const ask = async () => {
    try {
      const status = await api<Pick<ServerUpdateCheck, "current" | "compose">>("/api/updates/compose", { timeoutMs: 15_000 });
      if (!active) return;
      if (!status.current || !status.compose || (!status.compose.supported && status.compose.phase !== "failed")) throw new Error("Reconnecting");
      silentSince = 0;
      if (status.compose.phase !== "updating") return onEnd({ ...target, ...status, available: target.latest !== status.current && target.available });
    } catch {
      if (!active) return;
      silentSince ||= Date.now();
    }
    if (Date.now() >= deadline || (silentSince && Date.now() - silentSince > SILENT_FOR_MS)) return onEnd(null);
    timer = setTimeout(() => void ask(), FOLLOW_EVERY_MS);
  };
  timer = setTimeout(() => void ask(), FOLLOW_EVERY_MS);
  return () => { active = false; clearTimeout(timer); };
}

/** `otherServer`: the name of the server the desktop app's window shows when it isn't this computer's own; its update is
 * for whoever runs it, never this app's. */
export function serverUpdateRow(
  phase: ServerUpdatePhase,
  check: ServerUpdateCheck | null,
  bundle = appVersion(),
  otherServer: string | null = null,
): { label: string; subtitle?: string } {
  if (phase === "checking") return { label: t("sidebar.update.checking") };
  if (phase === "error") return { label: t("sidebar.update.checkFailed") };
  if (check?.install === "desktop") {
    if (phase !== "available" || !check.latest || !check.releaseUrl) return { label: t("sidebar.update.howDesktop") };
    return { label: t("sidebar.update.availableServer", { version: check.latest }), subtitle: t("sidebar.update.howDownload", { site: check.releaseUrl.replace(/^https:\/\//, "") }) };
  }
  if (check?.install === "managed") return { label: t("sidebar.update.managed") };
  if (phase === "available" && check?.latest) {
    const how = otherServer
      ? (check.restart ? "sidebar.update.howOtherRestart" : "sidebar.update.howOther")
      : (check.restart ? "sidebar.update.howRestart" : "sidebar.update.how");
    const subtitle = check.pinned ? t("settings.updates.pinned", { image: check.pinned }) : check.command ? t(how, { command: check.command }) : undefined;
    const label = otherServer
      ? t("sidebar.update.availableOther", { name: otherServer, version: check.latest })
      : t("sidebar.update.availableServer", { version: check.latest });
    return { label, subtitle };
  }
  if (phase === "reload" && check) {
    return { label: t("sidebar.update.reloadPage", { version: check.current }), subtitle: t("sidebar.update.pageVersion", { version: bundle }) };
  }
  if (phase === "up-to-date") {
    const label = otherServer ? t("sidebar.update.upToDateOther", { name: otherServer }) : t("sidebar.update.upToDate");
    return { label, subtitle: check ? `v${check.current}` : undefined };
  }
  return { label: t("sidebar.update.check") };
}
