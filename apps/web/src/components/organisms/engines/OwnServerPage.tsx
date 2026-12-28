import { useState } from "react";
import { WindowPresence } from "@/components/molecules/Window";
import { useStore } from "@/state/store";
import { t } from "@/lib/i18n";
import { useModelCompanies } from "@/state/server-data/model-companies";
import { Card } from "@/components/molecules/RowGroup";
import { NavRow } from "@/components/molecules/Row";
import { OtherOpenAiCompatServers } from "./OpenAiCompatServers";
import { PresetProviderMark } from "@/components/atoms/icons/ProviderIcons";
import { keyEntry, savedState } from "@/components/organisms/keys/key-catalog";
import { KeyCatalogRow } from "@/components/organisms/keys/KeysPage";
import { ConnectProviderDialog } from "./ConnectProviderDialog";
import { providerStatus } from "./ModelDirectory";

const FIRST_SERVER = keyEntry("openaiCompat");

export function OwnServerPage() {
  const { state } = useStore();
  const { value: answer } = useModelCompanies();
  const [connecting, setConnecting] = useState(false);
  const anthropic = answer?.providers.find((provider) => provider.id === "custom-anthropic" && provider.offered);
  const firstServerSaved = Boolean(state.config?.openaiCompat?.url) || savedState(FIRST_SERVER, state.config).configured;
  return (
    <>
      <Card><OtherOpenAiCompatServers /></Card>
      <Card label={t("settings.rows.more")}>
        {firstServerSaved && <KeyCatalogRow entry={FIRST_SERVER} />}
        <KeyCatalogRow entry={keyEntry("lmStudio")} />
        {anthropic && (
          <NavRow data-provider-row={anthropic.id} leading={<PresetProviderMark preset="anthropic" size={16} />} title={anthropic.label} hint={anthropic.note}
            value={providerStatus(anthropic).text} onClick={() => setConnecting(true)} />
        )}
      </Card>
      <WindowPresence>{connecting && anthropic && answer && (
        <ConnectProviderDialog key="connect-provider-dialog" provider={anthropic} place={answer.place} onClose={() => setConnecting(false)} />
      )}</WindowPresence>
    </>
  );
}
