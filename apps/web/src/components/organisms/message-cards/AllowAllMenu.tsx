import { useState } from "react";
import { allowAllNames } from "@/lib/allow-all";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { ChevronDown } from "@/icons";
import { CARD_BUTTON_MD, cardPrimary } from "./AskCard";
import type { Pending } from "./PendingApproval";
import { Menu, MenuTrigger } from "@/components/molecules/Menu";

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
      <MenuTrigger aria-label={t("approval.allowAll.more")} className={cn(cardPrimary(CARD_BUTTON_MD), "w-[26px] rounded-s-none active:[scale:none]! px-0 shadow-[inset_0.5px_0_0_color-mix(in_srgb,currentColor_12%,transparent)] rtl:shadow-[inset_-0.5px_0_0_color-mix(in_srgb,currentColor_12%,transparent)] pointer-coarse:w-11")}>
        <ChevronDown size={12} aria-hidden="true" />
      </MenuTrigger>
    </Menu>
  );
}
