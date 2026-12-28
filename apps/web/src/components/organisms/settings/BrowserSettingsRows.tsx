import { browserAvailable, browserUnavailableReason, builtInBrowserEnabled, builtInBrowserOffered } from "@/lib/feature-flags";
import { t } from "@/lib/i18n";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { useStore } from "@/state/store";
import { useDeviceApi } from "@/lib/other-device";
import { useDesktopCapabilities } from "@/components/organisms/app-frame/DesktopCapabilities";
import { Switch } from "@/components/atoms/Switch";
import { ItemRow } from "@/components/molecules/Row";
import { Card } from "@/components/molecules/RowGroup";
import { useConfigSave } from "./AppSettingsRows";

function BuiltInBrowserRow() {
  const { state } = useStore();
  const { capabilities } = useDesktopCapabilities();
  const browser = builtInBrowserEnabled(state.config);
  const desktopBrowser = browserAvailable(state.config);
  const browserInstallable = state.config?.browserEngine?.installable === true;
  const browserBlockedOnWindows = capabilities.host.platform === "win32" && !desktopBrowser && !browserInstallable;
  const { save, error } = useConfigSave("settings.experimental.error", useDeviceApi());

  return (
    <ItemRow
      title={t("settings.experimental.browser")}
      hint={desktopBrowser
        ? t("settings.w6a.browser.hint")
        : browserBlockedOnWindows
          ? t("settings.w6a.browser.windows")
          : state.config?.browserEngine?.kind === "unavailable" && browserInstallable
            ? t("settings.w6a.browser.notInstalled")
            : browserUnavailableReason(state.config)}
      error={error}
    >
      <Switch
        checked={browser}
        aria-label={t("settings.experimental.browserAria")}
        disabled={!browser && !desktopBrowser && !browserInstallable}
        onCheckedChange={(on) => save({ features: { browser: on } })}
      />
    </ItemRow>
  );
}

export function ServerSitesRow() {
  const { state } = useStore();
  const owner = useOwnerOrAdmin();
  const on = state.config?.browserEngine?.serverSites;
  const { save, error } = useConfigSave("settings.experimental.error", useDeviceApi());
  if (on === undefined || owner !== true || !builtInBrowserEnabled(state.config)) return null;

  return (
    <ItemRow
      title={t("settings.browser.serverSites")}
      hint={t("settings.w6a.browser.serverSitesDetail")}
      error={error}
    >
      <Switch
        checked={on}
        aria-label={t("settings.browser.serverSites")}
        onCheckedChange={(localNetwork) => save({ browserEngine: { egress: { localNetwork } } })}
      />
    </ItemRow>
  );
}

export function BrowserGroup() {
  if (!builtInBrowserOffered(useStore().state.config)) return null;
  return (
    <Card label={t("settings.grok.group.browser")} data-settings-block="browser">
      <BuiltInBrowserRow />
      <ServerSitesRow />
    </Card>
  );
}
