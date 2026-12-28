import { useState } from "react";
import { allowAllNames } from "@/lib/allow-all";
import { t } from "@/lib/i18n";
import { ChevronDown } from "@/icons";
import type { Pending } from "./PendingApproval";
import { Menu, MenuTrigger } from "@/components/molecules/Menu";

export const JOINED_ARROW = "tako-press relative inline-flex h-9 w-[26px] shrink-0 items-center justify-center rounded-e-full bg-primary text-primary-ink [--focus-tint:var(--color-focus-on-primary)] active:[scale:none]! ready:hover:bg-primary-hover off:bg-fill-pressed off:text-ink-off not-forced-colors:outline-none forced-colors:border shadow-[inset_0.5px_0_0_color-mix(in_srgb,currentColor_12%,transparent)] rtl:shadow-[inset_-0.5px_0_0_color-mix(in_srgb,currentColor_12%,transparent)] touch:h-11 touch:w-11";

export interface AllowAll {
  covers: Pending[];
  run(requests: readonly Pending[]): void;
}

export function AllowAllMenu({ covers, run }: AllowAll) {
  const [namedAtOpen, setNamedAtOpen] = useState<Pending[]>();
  const named = namedAtOpen ?? covers;
  const allowNamed = () => run(covers.filter(({ requestId }) => named.some((one) => one.requestId === requestId)));
  return (
    <Menu
      label={t("approval.allowAll.more")}
      side="top"
      wide
      onOpenChange={(open) => setNamedAtOpen(open ? covers : undefined)}
      rows={[{ key: "allow-all", label: t("approval.allowAll.action"), note: allowAllNames(named), onSelect: allowNamed }]}
    >
      <MenuTrigger aria-label={t("approval.allowAll.more")} className={JOINED_ARROW}>
        <ChevronDown size={12} aria-hidden="true" />
      </MenuTrigger>
    </Menu>
  );
}
