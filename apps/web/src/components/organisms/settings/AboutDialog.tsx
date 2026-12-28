import { useState } from "react";
import { cn } from "@/lib/cn";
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
import { ItemRow, rowCls } from "@/components/molecules/Row";
import "@/styles/settings.css";
import { ChevronRight } from "@/icons";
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
          <AboutLink href={RELEASES_URL} label={t("about.releases")} />
          <AboutLink href={LICENSE_URL} label={t("about.licenseLink")} />
          <a href={THIRD_PARTY_NOTICES_URL} target="_blank" rel="license noopener noreferrer" className={aboutRowCls}>
            <span>{t("about.notices")}</span>
            <ChevronRight size={12} aria-hidden="true" className="text-ink-secondary" />
          </a>
        </Card>
      </SettingsLook>
    </Dialog>
  );
}

const aboutRowCls = cn(rowCls, "justify-between text-label text-ink");

function AboutLink({ href, label }: { href: string; label: string }) {
  return (
    <Pressable look="row"
      onClick={() => void openExternalLink(href)} className={aboutRowCls}>
      <span>{label}</span>
      <ChevronRight size={12} aria-hidden="true" className="text-ink-secondary" />
    </Pressable>
  );
}
