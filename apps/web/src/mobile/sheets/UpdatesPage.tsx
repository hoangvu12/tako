import { useState, type ComponentProps } from "react";
import { RELEASES_URL } from "@/lib/app-links";
import { productName } from "@/lib/brand";
import { copyText } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import { PHONE_AREAS, type Release } from "@/lib/release-notes";
import { serverCheckPhase, type ServerUpdateCheck } from "@/lib/server-update";
import { Button } from "@/components/atoms/Button";
import { UpdateArt, UpdateNotes } from "@/components/organisms/app-frame/WhatsNewDialog";
import { WorkingDots } from "@/components/atoms/tako/WorkingIndicator";
import { useLatestFeed, useReleaseNotes, useUpdateCheck } from "@/state/server-data/updates";
import { apkBehind, releasesFor, type LatestFeed } from "../../../../../packages/shared/release-notes";
import { ExternalLink, Server, Smartphone } from "../../icons";
import { haptic } from "../haptics";
import { usePlatform, type MobilePlatform } from "../platform";
import { Sheet } from "../Sheet";
import { EmptyNote } from "@/components/molecules/EmptyNote";
import { LoadFailed } from "@/components/molecules/LoadFailed";
import { ItemRow, NavRow } from "@/components/molecules/Row";
import { Card, PanelSections } from "@/components/molecules/RowGroup";

interface Answer<Value> { value: Value | null; failed: boolean }

export function phoneAppRow(kind: MobilePlatform["kind"], version: string, { value: latest, failed }: Answer<LatestFeed>): { detail?: string; value?: string; url?: string } {
  if (kind !== "android") return {};
  if (!latest) return failed ? { detail: t("sidebar.update.checkFailed"), value: t("settings.updates.check") } : { detail: t("common.checking") };
  if (latest.android && apkBehind(latest, { version })) return { detail: t("mobile.updates.apkOut", { version: latest.android.version }), value: t("mobile.updates.download"), url: latest.android.url };
  return { detail: t("sidebar.update.upToDate") };
}

export function serverRow({ value: check, failed }: Answer<ServerUpdateCheck>): { label: string; detail?: string; value?: string; act?: "copy" | "release" | "check" } {
  if (!check) {
    const label = t("mobile.updates.serverTitle");
    return failed ? { label, detail: t("sidebar.update.checkFailed"), value: t("settings.updates.check"), act: "check" } : { label, detail: t("common.checking") };
  }
  const label = t("mobile.updates.serverVersion", { version: check.current });
  if (check.install === "desktop") {
    const how = t("mobile.updates.withDesktop", { app: productName() });
    return { label, detail: check.available && check.latest ? `${t("mobile.updates.serverOut", { version: check.latest })} ${how}` : how };
  }
  if (serverCheckPhase(check, check.current) !== "available" || !check.latest) return { label, detail: t("sidebar.update.upToDate") };
  const out = t("mobile.updates.serverOut", { version: check.latest });
  if (check.command) return { label, detail: `${out} ${t("sidebar.update.how", { command: check.command })}`, value: t("mobile.updates.copy"), act: "copy" };
  return { label, detail: out, ...(check.releaseUrl ? { value: t("settings.simple.updates.seeRelease"), act: "release" as const } : {}) };
}

function VersionRow({ onClick, ...row }: Pick<ComponentProps<typeof ItemRow>, "icon" | "title" | "hint" | "value"> & { onClick?: () => void }) {
  return onClick ? <NavRow {...row} onClick={onClick} drill={false} /> : <ItemRow {...row} />;
}

export function UpdatesPage({ onClose }: { onClose: () => void }) {
  const platform = usePlatform();
  const phone = useLatestFeed(platform.kind === "android"), server = useUpdateCheck(true);
  const [copied, setCopied] = useState(false);

  const app = phoneAppRow(platform.kind, platform.appVersion, phone);
  const srv = serverRow(server);
  const onApp = app.url ? () => { haptic("tap"); void platform.openExternal(app.url!); }
    : phone.failed && !phone.value ? () => { haptic("tap"); void phone.askAgain(); } : undefined;
  const onServer = srv.act ? () => {
    haptic("tap");
    const check = server.value;
    if (!check) return void server.askAgain();
    if (srv.act === "release" && check.releaseUrl) return void platform.openExternal(check.releaseUrl);
    if (srv.act === "copy" && check.command) return void (platform.writeClipboard?.(check.command) ?? copyText(check.command).then((result) => result === "copied")).then((ok) => setCopied(ok));
  } : undefined;
  return (
    <Sheet open onClose={onClose} title={t("settings.simple.page.updates")}>
      <div data-updates-page="">
        <PanelSections className="gap-7 px-4 pb-6">
          {platform.kind !== "web" && (
            <Card label={t("mobile.updates.thisPhone")}>
              <VersionRow icon={Smartphone} title={`${productName()} ${platform.appVersion}`} hint={app.detail} value={app.value} onClick={onApp} />
            </Card>
          )}
          <Card label={t("mobile.updates.server")}>
            <VersionRow icon={Server} title={srv.label} hint={srv.detail} value={copied && srv.act === "copy" ? t("mobile.updates.copied") : srv.value} onClick={onServer} />
          </Card>
        </PanelSections>
      </div>
    </Sheet>
  );
}

export function WhatsNewPage({ onClose, notes, updatedTo }: { onClose: () => void; notes?: readonly Release[]; updatedTo?: string }) {
  const platform = usePlatform();
  const { value: read, failed: isUnread, askAgain } = useReleaseNotes(!notes);
  const releases = notes ?? (read && releasesFor(read, PHONE_AREAS).slice(0, 1));
  const failed = isUnread && !releases;
  const version = releases?.[0]?.version;
  return (
    <Sheet open onClose={onClose} title={t("whatsNew.title")}>
      <div data-whats-new="" data-whats-new-updated={updatedTo ? "" : undefined}>
        <PanelSections className="gap-7 px-4 pb-6">
          {releases && version && (
            <div>
              <UpdateArt updated={Boolean(updatedTo)} className="rounded-[16px]" />
              <div className="px-1 pt-4">
                <UpdateNotes phone releases={releases} label={updatedTo ? t("updates.updated", { version: updatedTo }) : t("whatsNew.version", { version })} />
              </div>
              <Button look="primary" size="page" data-whats-new-done="" onClick={onClose} className="mt-5 w-full">
                {t("whatsNew.gotIt")}
              </Button>
            </div>
          )}
          {!releases && !failed && <div role="status" aria-label={t("loading.status")} className="flex justify-center py-12 text-ink-secondary"><WorkingDots size={5} /></div>}
          {failed && (
            <Card>
              <LoadFailed askAgain={askAgain}>{t("whatsNew.loadFailed")}</LoadFailed>
            </Card>
          )}
          {releases && !version && <EmptyNote look="page" title={t("whatsNew.none")} />}
          {(releases || failed) && (
            <Card>
              <NavRow icon={ExternalLink} title={t("whatsNew.allReleases")} onClick={() => void platform.openExternal(RELEASES_URL)} drill={false} />
            </Card>
          )}
        </PanelSections>
      </div>
    </Sheet>
  );
}
