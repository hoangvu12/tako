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
import { ItemRow, NavRow } from "@/components/molecules/Row";
import "@/styles/settings.css";
import { Card, SettingsLook } from "@/components/molecules/RowGroup";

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
        <Card footnote={t("about.license")}>
          <ItemRow title={version ?? ""} leading={<img src="/app-icon.svg" alt="" width={24} height={24} className="size-6" />}>
            <Button size="row" data-autofocus onClick={copy}>{copied ? t("about.copied") : t("about.copyVersion")}</Button>
          </ItemRow>
          {connected && <ItemRow title={connected}>{null}</ItemRow>}
        </Card>
        <Card>
          <NavRow external title={t("about.releases")} onClick={() => void openExternalLink(RELEASES_URL)} />
          <NavRow external title={t("about.licenseLink")} onClick={() => void openExternalLink(LICENSE_URL)} />
          <NavRow external title={t("about.notices")} onClick={() => window.open(THIRD_PARTY_NOTICES_URL, "_blank", "noopener,noreferrer")} />
        </Card>
      </SettingsLook>
    </Dialog>
  );
}
