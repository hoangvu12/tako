import { useState } from "react";
import { allowAllNames } from "@/lib/allow-all";
import { t } from "@/lib/i18n";
import type { Pending } from "./PendingApproval";
import { MenuArrow } from "@/components/atoms/Button";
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
      <MenuTrigger render={<MenuArrow label={t("approval.allowAll.more")} />} />
    </Menu>
  );
}
