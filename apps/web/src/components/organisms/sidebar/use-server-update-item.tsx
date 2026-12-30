import { useEffect, useState } from "react";

import type { MenuRow } from "@/components/molecules/Menu";
import { showsOtherServer } from "@/components/organisms/settings/AppVersionRow";
import { Check, Loader2, RefreshCw } from "@/icons";
import { appVersion, openExternalLink } from "@/lib/app-links";
import { t } from "@/lib/i18n";
import { useOtherServerName } from "@/lib/other-server";
import { friendlyError } from "@/lib/plain-error";
import { serverCheckPhase, serverUpdateRow, type ServerUpdateCheck, type ServerUpdatePhase } from "@/lib/server-update";
import { useUpdateCheck } from "@/state/server-data/updates";
import type { AppUpdateBridge } from "../../../../../desktop/app-update.mjs";

function UpdateIcon({ phase }: { phase: ServerUpdatePhase }) {
  if (phase === "checking") return <Loader2 size={16} className="animate-spin" />;
  if (phase === "up-to-date") return <Check size={16} />;
  return <RefreshCw size={16} />;
}

export function updateNoteworthy(phase: ServerUpdatePhase): boolean {
  return phase === "available" || phase === "reload";
}

interface UpdateEntry {
  item: MenuRow & { onSelect: () => void };
  phase: ServerUpdatePhase;
  label: string;
  detail?: string;
  check?: ServerUpdateCheck | null;
}

async function ownAppUpdater(): Promise<AppUpdateBridge | null> {
  const bridge = window.takoDesktop?.appUpdate;
  if (!bridge?.download || showsOtherServer()) return null;
  const state = await bridge.state().catch(() => null);
  return state?.mode === "self" ? bridge : null;
}

const UP_TO_DATE_SHOWN_MS = 3_000;

export function useServerUpdateItem({ isOwnPage = false } = {}): UpdateEntry {
  const [ownCheck, setOwnCheck] = useState<{ phase: ServerUpdatePhase; error?: unknown }>({ phase: "idle" });
  const [usesServerCheck, setUsesServerCheck] = useState(isOwnPage);
  const [isAsking, setIsAsking] = useState(false);
  const [isUpToDateOld, setIsUpToDateOld] = useState(false);
  const otherServer = useOtherServerName();
  const { value: check, failed, whyFailed, askAgain } = useUpdateCheck(usesServerCheck);

  const serverPhase = failed ? "error" : check ? serverCheckPhase(check) : "checking";
  const phaseNow = isAsking ? "checking" : usesServerCheck ? serverPhase : ownCheck.phase;
  const phase = phaseNow === "up-to-date" && isUpToDateOld && !isOwnPage ? "idle" : phaseNow;
  useEffect(() => {
    if (phase !== "up-to-date") return;
    const timer = setTimeout(() => setIsUpToDateOld(true), UP_TO_DATE_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  const lookForUpdate = async () => {
    const own = await ownAppUpdater();
    if (!own) return usesServerCheck ? askAgain() : setUsesServerCheck(true);
    setUsesServerCheck(false);
    await own.download?.();
    const state = await own.state();
    setOwnCheck({ phase: state.ready || state.manual ? "idle" : state.failed ? "error" : state.available ? "idle" : "up-to-date" });
  };
  const row = serverUpdateRow(phase, check, appVersion(), otherServer);
  const cause = usesServerCheck ? whyFailed : ownCheck.error;
  const error = phase === "error" && cause ? friendlyError(cause) : "";
  const detail = error || row.subtitle;
  return {
    phase, check, label: row.label, detail,
    item: {
      key: "update",
      ...(phase === "error" ? { label: t("sidebar.update.checkFailedShort") } : { label: row.label, note: detail }),
      icon: <UpdateIcon phase={phase} />,
      disabled: phase === "checking",
      keepsOpen: true,
      dot: updateNoteworthy(phase) ? "accent" : undefined,
      onSelect: () => {
        if (phase === "available" && check?.releaseUrl) return void openExternalLink(check.releaseUrl);
        if (phase === "reload") return window.location.reload();
        setIsAsking(true);
        setIsUpToDateOld(false);
        void lookForUpdate()
          .catch((cause: unknown) => setOwnCheck({ phase: "error", error: cause }))
          .finally(() => setIsAsking(false));
      },
    },
  };
}
