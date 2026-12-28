import { useState } from "react";
import { RELEASES_URL } from "@/lib/app-links";
import { productName } from "@/lib/brand";
import { copyText } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import { PHONE_AREAS, type Release } from "@/lib/release-notes";
import { serverCheckPhase, type ServerUpdateCheck } from "@/lib/server-update";
import { UpdateArt, UpdateNotes } from "@/components/organisms/app-frame/WhatsNewDialog";
import { WorkingDots } from "@/components/atoms/tako/WorkingIndicator";
import { useLatestFeed, useReleaseNotes, useUpdateCheck } from "@/state/server-data/updates";
import { apkBehind, releasesFor, type LatestFeed } from "../../../../../packages/shared/release-notes";
import { ExternalLink, Server, Smartphone } from "../../icons";
import { haptic } from "../haptics";
import { usePlatform, type MobilePlatform } from "../platform";
import { Sheet } from "../Sheet";
import { SettingsRow, SettingsSection } from "./SettingsRow";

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
      <div data-updates-page="" className="pb-6">
        {platform.kind !== "web" && (
          <SettingsSection card title={t("mobile.updates.thisPhone")}>
            <SettingsRow icon={<Smartphone />} label={`${productName()} ${platform.appVersion}`} detail={app.detail} value={app.value} onClick={onApp} chevron={false} />
          </SettingsSection>
        )}
        <SettingsSection card title={t("mobile.updates.server")}>
          <SettingsRow icon={<Server />} label={srv.label} detail={srv.detail} value={copied && srv.act === "copy" ? t("mobile.updates.copied") : srv.value} onClick={onServer} chevron={false} />
        </SettingsSection>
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
      <div data-whats-new="" data-whats-new-updated={updatedTo ? "" : undefined} className="pb-6">
        {releases && version && (
          <div className="mx-4">
            <UpdateArt updated={Boolean(updatedTo)} className="rounded-[16px]" />
            <div className="px-1 pt-4">
              <UpdateNotes phone releases={releases} label={updatedTo ? t("updates.updated", { version: updatedTo }) : t("whatsNew.version", { version })} />
            </div>
            <button type="button" data-whats-new-done="" onClick={onClose}
              className="mt-5 flex h-12 w-full cursor-pointer items-center justify-center rounded-full border-0 bg-ink text-[16px] font-semibold text-app active:opacity-80">
              {t("whatsNew.gotIt")}
            </button>
          </div>
        )}
        {!releases && !failed && <div role="status" aria-label={t("loading.status")} className="flex justify-center py-12 text-ink-secondary"><WorkingDots size={5} /></div>}
        {failed && (
          <SettingsSection card>
            <SettingsRow label={t("whatsNew.loadFailed")} value={t("common.tryAgain")} onClick={() => void askAgain()} chevron={false} />
          </SettingsSection>
        )}
        {releases && !version && <p className="mx-8 mb-2 text-[15px] text-ink-secondary">{t("whatsNew.none")}</p>}
        {(releases || failed) && (
          <SettingsSection card>
            <SettingsRow icon={<ExternalLink />} label={t("whatsNew.allReleases")} onClick={() => void platform.openExternal(RELEASES_URL)} chevron={false} />
          </SettingsSection>
        )}
      </div>
    </Sheet>
  );
}
