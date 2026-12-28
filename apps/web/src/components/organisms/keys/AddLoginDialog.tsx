import { use, useState } from "react";

import type { LoginBots } from "../../../../../../packages/shared/logins";
import { t } from "@/lib/i18n";
import { useLoginSaves } from "@/state/server-data/logins";
import { LoginBotPicker, LoginForm } from "./LoginForm";
import { Checkbox } from "@/components/atoms/Checkbox";
import { ChoiceLabel } from "@/components/atoms/ChoiceLabel";
import { Dialog } from "@/components/molecules/Dialog";
import { InDrawer } from "@/components/molecules/Window";
import { SettingsSwitch } from "@/mobile/sheets/SettingsRow";

export function AddLoginDialog({ bots, onClose }: {
  bots: ReadonlyArray<{ id: string; name: string }>;
  onClose: () => void;
}) {
  const { add } = useLoginSaves();
  const [site, setSite] = useState("");
  const [allowed, setAllowed] = useState<LoginBots>("all");
  const [exactHost, setExactHost] = useState(false);
  return (
    <Dialog data-panel-modal="login" title={t("mobile.vault.addLogin")} description={t("logins.private")} onClose={onClose}>
      <LoginForm site={{ value: site, onChange: setSite }} compact submitLabel={t("settings.logins.save")} autoFocus
        onCancel={onClose}
        onSubmit={async (fields) => {
          await add(site, fields, allowed, exactHost);
          onClose();
        }}>
        <ExactHostChoice checked={exactHost} onChange={setExactHost} label={t("settings.logins.exactHost")} drawerWords={{ label: t("settings.logins.exactHostOnly"), detail: t("settings.logins.exactHostNotElse") }} />
        <LoginBotPicker value={allowed} onChange={setAllowed} bots={bots} />
      </LoginForm>
    </Dialog>
  );
}

export function ExactHostChoice({ checked, onChange, label, drawerWords = { label } }: { checked: boolean; onChange: (checked: boolean) => void; label: string; drawerWords?: { label: string; detail?: string } }) {
  if (use(InDrawer)) return <SettingsSwitch {...drawerWords} checked={checked} onChange={onChange} />;
  return <ChoiceLabel box={<Checkbox name="exactHost" checked={checked} onCheckedChange={onChange} />}>{label}</ChoiceLabel>;
}
