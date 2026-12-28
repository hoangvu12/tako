import { browserAvailable, browserUnavailableReason, builtInBrowserEnabled, builtInBrowserOffered } from "@/lib/feature-flags";
import { t } from "@/lib/i18n";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { useStore } from "@/state/store";
import { useDeviceApi } from "@/lib/other-device";
import { useDesktopCapabilities } from "@/components/organisms/app-frame/DesktopCapabilities";
import { Switch } from "@/components/atoms/Switch";
import { SettingRow, SettingsGroup, SettingsRows } from "@/components/molecules/SettingsPrimitives";
import { useConfigSave } from "./AppSettingsRows";

function BuiltInBrowserRow() {
  const { state } = useStore();
  const { capabilities } = useDesktopCapabilities();
  const browser = builtInBrowserEnabled(state.config);
  const desktopBrowser = browserAvailable(state.config);
  const browserInstallable = state.config?.browserEngine?.installable === true;
  const browserBlockedOnWindows = capabilities.host.platform === "win32" && !desktopBrowser && !browserInstallable;
  const { save, message } = useConfigSave("settings.experimental.error", useDeviceApi());

  return (
    <SettingRow
      title={t("settings.experimental.browser")}
      subtitle={desktopBrowser
        ? t("settings.w6a.browser.hint")
        : browserBlockedOnWindows
          ? t("settings.w6a.browser.windows")
          : state.config?.browserEngine?.kind === "unavailable" && browserInstallable
            ? t("settings.w6a.browser.notInstalled")
            : browserUnavailableReason(state.config)}
      message={message}
    >
      <Switch
        checked={browser}
        aria-label={t("settings.experimental.browserAria")}
        disabled={!browser && !desktopBrowser && !browserInstallable}
        onCheckedChange={(on) => save({ features: { browser: on } })}
      />
    </SettingRow>
  );
}

/** Self-hosted servers only, for the owner: browserEngine.egress.localNetwork lets bots' browsers open this server's
 * own sites and its local network. Tako's own ports, cloud metadata and link-local addresses stay closed. */
export function ServerSitesRow() {
  const { state } = useStore();
  const owner = useOwnerOrAdmin();
  const on = state.config?.browserEngine?.serverSites;
  const { save, message } = useConfigSave("settings.experimental.error", useDeviceApi());
  if (on === undefined || owner !== true || !builtInBrowserEnabled(state.config)) return null;

  return (
    <SettingRow
      title={t("settings.browser.serverSites")}
      subtitle={t("settings.w6a.browser.serverSitesDetail")}
      message={message}
    >
      <Switch
        checked={on}
        aria-label={t("settings.browser.serverSites")}
        onCheckedChange={(localNetwork) => save({ browserEngine: { egress: { localNetwork } } })}
      />
    </SettingRow>
  );
}

export function BrowserGroup() {
  if (!builtInBrowserOffered(useStore().state.config)) return null;
  return (
    <SettingsGroup label={t("settings.grok.group.browser")} block="browser">
      <SettingsRows>
        <BuiltInBrowserRow />
        <ServerSitesRow />
      </SettingsRows>
    </SettingsGroup>
  );
}
