import { useState } from "react";

import type { LoginBots } from "../../../../../../packages/shared/logins";
import { t } from "@/lib/i18n";
import { useLoginSaves } from "@/state/server-data/logins";
import { LoginBotPicker, LoginForm } from "./LoginForm";
import { DialogPane, GrokDialog } from "@/components/molecules/GrokDialog";

export function AddLoginDialog({ bots, onClose }: {
  bots: ReadonlyArray<{ id: string; name: string }>;
  onClose: () => void;
}) {
  const { add } = useLoginSaves();
  const [site, setSite] = useState("");
  const [allowed, setAllowed] = useState<LoginBots>("all");
  const [exactHost, setExactHost] = useState(false);
  return (
    <DialogPane.Provider value={false}>
      <GrokDialog data-panel-modal="login" title={t("settings.logins.add")} description={t("logins.private")} onClose={onClose}>
        <LoginForm site={{ value: site, onChange: setSite }} compact submitLabel={t("settings.logins.save")} autoFocus
          onCancel={onClose}
          onSubmit={async (fields) => {
            await add(site, fields, allowed, exactHost);
            onClose();
          }}>
          <ExactHostChoice checked={exactHost} onChange={setExactHost} label={t("settings.logins.exactHost")} />
          <LoginBotPicker value={allowed} onChange={setAllowed} bots={bots} />
        </LoginForm>
      </GrokDialog>
    </DialogPane.Provider>
  );
}

export function ExactHostChoice({ checked, onChange, label }: { checked: boolean; onChange: (checked: boolean) => void; label: string }) {
  return (
    <label className="flex items-start gap-2 text-[13px] leading-[18px] text-ink">
      <input type="checkbox" name="exactHost" className="mt-[2px]" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  );
}
