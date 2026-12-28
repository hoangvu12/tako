import { useMemo, useState } from "react";
import { WindowPresence } from "@/components/molecules/Window";

import updateCrowd from "@/assets/whats-new/update-crowd.webp";
import { RELEASES_URL, openExternalLink } from "@/lib/app-links";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { NOTES_SHOWN_FIRST, changesIn, groupChanges, type Release, type ReleaseIcon, type ReleaseItem, type ReleaseKind } from "@/lib/release-notes";
import { Icon, type IconName } from "@/components/atoms/icons/Icon";
import { Button } from "@/components/atoms/Button";
import { Dialog } from "@/components/molecules/Dialog";

const KIND_LABEL: Record<ReleaseKind, "whatsNew.kind.new" | "whatsNew.kind.better" | "whatsNew.kind.fixed"> = {
  new: "whatsNew.kind.new", better: "whatsNew.kind.better", fixed: "whatsNew.kind.fixed",
};

const CHANGE_ICON: Record<ReleaseIcon, IconName> = {
  spark: "sparkle", bolt: "lightning", check: "check", cloud: "cloud", chat: "chat-bubbles", phone: "device-mobile", file: "folder",
  photo: "image", key: "key", moon: "moon", eraser: "trash", bell: "bell", eye: "eye",
};
const KIND_ICON: Record<ReleaseKind, ReleaseIcon> = { new: "spark", better: "bolt", fixed: "check" };

function ChangeIcon({ item }: { item: ReleaseItem }) {
  return (
    <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center text-ink-secondary">
      <Icon name={CHANGE_ICON[item.icon ?? KIND_ICON[item.kind ?? "new"]]} size={16} />
    </span>
  );
}

export function UpdateArt({ updated, className }: { updated: boolean; className?: string }) {
  return (
    <div data-whats-new-art="" className={cn("relative h-[112px] shrink-0 overflow-hidden drawer:-mt-3.25", className)}>
      <img src={updateCrowd} alt="" aria-hidden="true" draggable={false}
        className="pointer-events-none absolute inset-0 size-full select-none object-cover" />
      {updated && (
        <span className="absolute left-3 top-3 rounded-full bg-[#fdfdfd]/88 px-2 py-0.5 text-[11px] font-semibold leading-4 text-[#1c1c1c]">
          {t("whatsNew.pill")}
        </span>
      )}
    </div>
  );
}

export function UpdateNotes({ releases, label, phone = false }: { releases: readonly Release[]; label: string; phone?: boolean }) {
  const all = useMemo(() => changesIn(releases), [releases]);
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? all : all.slice(0, NOTES_SHOWN_FIRST);
  const groups = groupChanges(shown);
  const text = phone ? "text-[15px] leading-[21px]" : "text-[14px] leading-[20px] drawer:text-lead";
  return (
    <div data-whats-new-notes="">
      <p className="m-0 text-[13px] leading-[18px] tracking-[0.015em] text-ink-secondary drawer:text-lead drawer:tracking-normal">{label}</p>
      {groups.map((group) => (
        <section key={group.kind ?? "all"} data-change-kind={group.kind ?? "all"} className="mt-4">
          {group.kind && <h3 className="m-0 mb-1 text-[13px] leading-[18px] font-normal tracking-[0.015em] text-ink-secondary">{t(KIND_LABEL[group.kind])}</h3>}
          <ul className="m-0 flex list-none flex-col p-0">
            {group.items.map((item, index) => (
              <li key={`${group.kind}-${index}`} className={cn("flex items-start gap-2.5 py-[5px] text-pretty text-ink", text)}>
                <ChangeIcon item={item} />
                <span className="pt-0.5">{item.text}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {!expanded && all.length > NOTES_SHOWN_FIRST && (
        <Button look="quiet" data-whats-new-all="" onClick={() => setExpanded(true)} className="-ms-3 mt-2 drawer:-ms-4">
          {t("whatsNew.seeAll", { count: all.length })}
        </Button>
      )}
    </div>
  );
}

export function WhatsNewDialog({ open, releases, version, updated = false, onClose }: { open: boolean; releases: readonly Release[]; version: string; updated?: boolean; onClose: () => void }) {
  return <WindowPresence>{open && releases.length > 0 && <WhatsNewSheet key="whats-new" releases={releases} version={version} updated={updated} onClose={onClose} />}</WindowPresence>;
}

function WhatsNewSheet({ releases, version, updated, onClose }: { releases: readonly Release[]; version: string; updated: boolean; onClose: () => void }) {
  return (
    <Dialog
      data-whats-new=""
      data-whats-new-updated={updated ? "" : undefined}
      banner={<UpdateArt updated={updated} />}
      title={updated ? t("whatsNew.heading") : t("whatsNew.title")}
      onClose={onClose}
      alwaysOnFooter={<>
        <Button onClick={() => void openExternalLink(RELEASES_URL)} className="me-auto">{t("whatsNew.allReleases")}</Button>
        <Button look="primary" data-autofocus="" data-whats-new-done="" onClick={onClose}>{t("whatsNew.gotIt")}</Button>
      </>}
    >
      <div className="px-2.5 drawer:px-1">
        <UpdateNotes releases={releases} label={updated ? t("updates.updated", { version }) : t("whatsNew.version", { version })} />
      </div>
    </Dialog>
  );
}
