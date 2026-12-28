import { useEffect, useState } from "react";
import { ShieldAlert } from "@/icons";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { api } from "@/state/api";
import { Button } from "@/components/atoms/Button";
import { NoticeCard, NotNowButton } from "@/components/molecules/NoticeCard";
import { Problem } from "@/components/molecules/Problem";

type FirewallState = { state: { blocked: boolean } };

export function useFirewallBlock(ask: boolean) {
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    if (!ask) return;
    let live = true;
    void api<FirewallState>("/api/desktop-app/firewall/check", { method: "POST", body: "{}", background: true })
      .then(({ state }) => { if (live) setBlocked(state.blocked); }, () => {});
    return () => { live = false; };
  }, [ask]);
  const fix = async () => {
    const { state } = await api<FirewallState>("/api/desktop-app/firewall/fix", { method: "POST", body: "{}" });
    setBlocked(state.blocked);
    return state.blocked;
  };
  return { blocked, fix, dismiss: () => setBlocked(false) };
}

export function FirewallCard({ onFix, onDismiss }: { onFix: () => Promise<boolean>; onDismiss: () => void }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const fix = () => {
    setBusy(true); setFailed(null);
    void onFix().then((blocked) => { if (blocked) setFailed(t("firewall.stillBlocked")); }, (cause: unknown) => setFailed(friendlyError(cause)))
      .finally(() => setBusy(false));
  };
  return <NoticeCard titleId="firewall-notice-title" notice="firewall" icon={ShieldAlert} title={t("firewall.title")} onDismiss={onDismiss}>
    <p className="mb-3 mt-1 text-pretty text-label text-ink-secondary">{t("firewall.body")}</p>
    <Problem at="inline" className="mb-3">{failed}</Problem>
    <div className="flex flex-wrap items-center gap-3">
      <Button look="primary" busy={busy} data-firewall-fix="" onClick={fix}>
        {t("firewall.fix")}
      </Button>
      <NotNowButton onClick={onDismiss} />
    </div>
  </NoticeCard>;
}
