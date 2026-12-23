import { useEffect, useState } from "react";
import { AnimatePresence } from "motion/react";
import { useStore } from "@/state/store";
import { t } from "@/lib/i18n";
import { cachedProviders, loadProviders } from "@/lib/model-providers";
import { Card, NavRow } from "../ListRows";
import { OtherOpenAiCompatServers } from "../OpenAiCompatServers";
import { PresetProviderMark } from "../ProviderIcons";
import { keyEntry, savedState } from "../keys/key-catalog";
import { KeyCatalogRow } from "../keys/KeysPage";
import { ConnectProviderDialog } from "./ConnectProviderDialog";
import { providerStatus } from "./ModelDirectory";

const FIRST_SERVER = keyEntry("openaiCompat");

export function OwnServerPage() {
  const { state } = useStore();
  const [answer, setAnswer] = useState(cachedProviders);
  const [connecting, setConnecting] = useState(false);
  useEffect(() => {
    let live = true;
    loadProviders().then((next) => { if (live) setAnswer(next); }, () => {});
    return () => { live = false; };
  }, [state.instances]);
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
      <AnimatePresence>{connecting && anthropic && answer && (
        <ConnectProviderDialog key="connect-provider-dialog" provider={anthropic} place={answer.place} onClose={() => setConnecting(false)} />
      )}</AnimatePresence>
    </>
  );
}
