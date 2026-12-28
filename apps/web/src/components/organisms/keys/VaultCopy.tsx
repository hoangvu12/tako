import { useEffect, useState } from "react";
import { Checkbox } from "@/components/atoms/Checkbox";
import { ChoiceLabel } from "@/components/atoms/ChoiceLabel";
import { Button } from "@/components/atoms/Button";
import type { LoginBots, LoginSummary } from "../../../../../../packages/shared/logins";
import { t } from "@/lib/i18n";
import { LoginBotPicker } from "./LoginForm";
import type { SavedSecretSummary } from "../../../../../../packages/shared/saved-secrets";
import { Dialog } from "@/components/molecules/Dialog";
import { fieldLabelCls } from "@/components/molecules/GrokDialog";
import { DRAWER_STUCK_ACTIONS } from "@/components/molecules/drawer-look";
import { Dropdown } from "@/components/molecules/Dropdown";
import { cn } from "@/lib/cn";
import { friendlyError } from "@/lib/plain-error";
import { Problem } from "@/components/molecules/Problem";

type VaultCopyPlace = { key: string; kind: string; label: string };

export function useVaultCopyPlaces(allowed: boolean): VaultCopyPlace[] | null {
  const [places, setPlaces] = useState<VaultCopyPlace[] | null>(null);
  useEffect(() => {
    const bridge = window.takoDesktop?.vaultCopy;
    if (!allowed || !bridge) return;
    let alive = true;
    bridge.places().then((answer) => { if (alive) setPlaces(answer.places); }, () => { if (alive) setPlaces([]); });
    return () => { alive = false; };
  }, [allowed]);
  return places;
}

export function VaultCopyDialog({
  places, logins, secrets, onePassword, onClose,
}: {
  places: VaultCopyPlace[];
  logins: LoginSummary[];
  secrets: SavedSecretSummary[];
  onePassword: boolean;
  onClose: () => void;
}) {
  const [dest, setDest] = useState(places[0]!.key);
  const [pickedLogins, setPickedLogins] = useState<ReadonlySet<string>>(() => new Set());
  const [pickedSecrets, setPickedSecrets] = useState<ReadonlySet<string>>(() => new Set());
  const [pickedOnePassword, setPickedOnePassword] = useState(false);
  const [botsThere, setBotsThere] = useState<ReadonlyArray<{ id: string; name: string }>>([]);
  const [forBots, setForBots] = useState<LoginBots>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    const bridge = window.takoDesktop?.vaultCopy;
    if (!bridge) return;
    let alive = true;
    setBotsThere([]);
    setForBots([]);
    bridge.bots(dest).then((answer) => { if (alive) setBotsThere(answer); }, () => {});
    return () => { alive = false; };
  }, [dest]);
  const picked = pickedLogins.size + pickedSecrets.size + (pickedOnePassword ? 1 : 0);
  const toggle = (set: ReadonlySet<string>, id: string, on: boolean) => {
    const next = new Set(set);
    if (on) next.add(id); else next.delete(id);
    return next;
  };

  const run = async () => {
    const bridge = window.takoDesktop?.vaultCopy;
    if (!bridge || !picked) return;
    setBusy(true);
    setError(null);
    try {
      const result = await bridge.run({
        dest,
        logins: [...pickedLogins],
        secrets: [...pickedSecrets],
        secretLabels: secrets.filter((secret) => pickedSecrets.has(secret.id)).map((secret) => secret.label),
        onePassword: pickedOnePassword,
        bots: forBots,
      });
      const place = places.find((entry) => entry.key === dest)?.label ?? "";
      if (!result.kept.length) setError(result.failed[0]?.error ?? t("settings.vault.copyNone"));
      else if (result.failed.length) setDone(t("settings.vault.copyPartial", { kept: String(result.kept.length), place, failed: String(result.failed.length) }));
      else setDone(t("settings.vault.copyDone", { count: String(result.kept.length), place }));
    } catch (cause) {
      setError(friendlyError(cause, t("settings.vault.copyNone")));
    }
    setBusy(false);
  };

  return (
    <Dialog data-panel-modal="vault-copy" title={t("settings.vault.copyTitle")} description={t("settings.vault.copyHint")} onClose={onClose}>
      <div className="flex flex-col gap-4" data-vault-copy-dialog="">
        <div className="flex flex-col gap-1.5">
          <span className={fieldLabelCls}>{t("settings.vault.copyWhere")}</span>
          <Dropdown look="field" label={t("settings.vault.copyWhere")} value={dest} options={places.map(({ key, label }) => ({ value: key, label }))} onValueChange={setDest} disabled={busy || !!done} data-vault-copy-dest="" />
        </div>
        <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0" disabled={busy || !!done} data-vault-copy-items="">
          <legend className={cn(fieldLabelCls, "mb-1")}>{t("settings.vault.copyItems")}</legend>
          <div className={cn("flex flex-col gap-1.5 touch:gap-0", logins.length + secrets.length > 7 && "max-h-56 overflow-y-auto")}>
            {logins.map((login) => (
              <ChoiceLabel key={login.id} className="px-2.5" box={<Checkbox disabled={busy || !!done} checked={pickedLogins.has(login.id)} onCheckedChange={(isPicked) => setPickedLogins(toggle(pickedLogins, login.id, isPicked))} />}>
                <span className="min-w-0 truncate" dir="ltr">{login.site}</span>
                <span className="min-w-0 truncate text-ink-secondary" dir="auto">{login.username || t("settings.logins.noUsername")}</span>
              </ChoiceLabel>
            ))}
            {secrets.map((secret) => (
              <ChoiceLabel key={secret.id} className="px-2.5" box={<Checkbox disabled={busy || !!done} checked={pickedSecrets.has(secret.id)} onCheckedChange={(isPicked) => setPickedSecrets(toggle(pickedSecrets, secret.id, isPicked))} />}>
                <span className="min-w-0 truncate">{secret.label}</span>
              </ChoiceLabel>
            ))}
            {onePassword && (
              <ChoiceLabel className="px-2.5" box={<Checkbox disabled={busy || !!done} checked={pickedOnePassword} onCheckedChange={setPickedOnePassword} />}>
                <span>{t("settings.vault.copyOnePassword")}</span>
              </ChoiceLabel>
            )}
          </div>
        </fieldset>
        {botsThere.length > 0 && <div data-settings-card="" className="px-2.5 drawer:overflow-hidden drawer:rounded-[16px] drawer:px-0"><LoginBotPicker value={forBots} onChange={setForBots} bots={botsThere} disabled={busy || !!done} /></div>}
        <Problem>{error}</Problem>
        {done && <p role="status" className="m-0 px-2.5 text-small text-ink-secondary" data-vault-copy-done="">{done}</p>}
        <div className={cn("flex justify-end gap-2", DRAWER_STUCK_ACTIONS)}>
            <Button className={cn(!done && "drawer:hidden")} onClick={onClose}>{done ? t("common.done") : t("common.cancel")}</Button>
          {!done && (
              <Button look="primary" busy={busy} busyLabel={t("settings.vault.copying")} disabled={!picked} data-vault-copy-run="" onClick={() => void run()}>
                {error ? t("common.tryAgain") : t("settings.vault.copyAction")}
              </Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}
