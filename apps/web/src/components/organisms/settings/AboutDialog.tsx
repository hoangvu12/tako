import { useState } from "react";
import { WindowPresence } from "@/components/molecules/Window";

import {
  LICENSE_URL,
  RELEASES_URL,
  THIRD_PARTY_NOTICES_URL,
  appVersion,
  openExternalLink,
  platformLabel,
} from "@/lib/app-links";
import { productName } from "@/lib/brand";
import { t } from "@/lib/i18n";
import { useOtherServerName } from "@/lib/other-server";
import { copyText } from "@/lib/copy-text";
import { Dialog } from "@/components/molecules/Dialog";
import { Button } from "@/components/atoms/Button";
import { Pressable } from "@/components/atoms/Pressable";
import { SettingRow, SettingsGroup, SettingsLook, SettingsRows } from "@/components/molecules/SettingsPrimitives";
import "@/styles/settings.css";
import { ChevronRight } from "@/icons";

export function aboutVersionLines({ app, bundle, platform, server }: {
  app?: { version: string } | null;
  bundle: string;
  platform: string | null;
  server: string | null;
}): string[] {
  const line = (version: string) => `${t("about.version", { version })}${platform ? ` · ${platform}` : ""}`;
  if (!app?.version) return [line(bundle)];
  return server ? [line(app.version), t("about.connectedTo", { name: server, version: bundle })] : [line(app.version)];
}

export function AboutDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return <WindowPresence>{open && <AboutSheet key="about" onClose={onClose} />}</WindowPresence>;
}

function AboutSheet({ onClose }: { onClose: () => void }) {
  const server = useOtherServerName(true);
  const [copied, setCopied] = useState(false);
  const lines = aboutVersionLines({ app: window.takoDesktop?.app, bundle: appVersion(), platform: platformLabel(window.takoDesktop?.platform), server });
  const [version, connected] = lines;
  const copy = () => void copyText([productName(), ...lines].join("\n")).then((result) => setCopied(result === "copied"));

  return (
    <Dialog data-about="" title={productName()} onClose={onClose}>
      <SettingsLook>
        <SettingsGroup footnote={t("about.license")}>
          <SettingsRows>
            <SettingRow title={version ?? ""} icon={<img src="/app-icon.svg" alt="" width={24} height={24} className="size-6" />}>
              <Button size="row" data-autofocus onClick={copy}>{copied ? t("about.copied") : t("about.copyVersion")}</Button>
            </SettingRow>
            {connected && <SettingRow title={connected}>{null}</SettingRow>}
          </SettingsRows>
        </SettingsGroup>
        <SettingsGroup>
          <SettingsRows>
            <AboutLink href={RELEASES_URL} label={t("about.releases")} />
            <AboutLink href={LICENSE_URL} label={t("about.licenseLink")} />
            <a href={THIRD_PARTY_NOTICES_URL} target="_blank" rel="license noopener noreferrer" className={aboutRowCls}>
              <span>{t("about.notices")}</span>
              <ChevronRight size={12} aria-hidden="true" className="text-ink-secondary" />
            </a>
          </SettingsRows>
        </SettingsGroup>
      </SettingsLook>
    </Dialog>
  );
}

const aboutRowCls = "flex items-center justify-between gap-2 rounded-square px-2 py-1.5 text-label tracking-[0.015em] text-ink";

function AboutLink({ href, label }: { href: string; label: string }) {
  return (
    <Pressable look="row"
      onClick={() => void openExternalLink(href)} className={aboutRowCls}>
      <span>{label}</span>
      <ChevronRight size={12} aria-hidden="true" className="text-ink-secondary" />
    </Pressable>
  );
}
