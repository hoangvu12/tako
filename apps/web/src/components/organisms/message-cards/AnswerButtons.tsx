import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { phoneApp } from "@/lib/store-app";
import { Button, MenuArrow } from "@/components/atoms/Button";
import { Menu, MenuTrigger, type MenuRow } from "@/components/molecules/Menu";

export type ArrowSpace = "inside" | "beside" | undefined;

interface Answer {
  tag?: string;
  onClick: () => void;
  children: ReactNode;
}

const marked = (tag: string | undefined, answer: "allow" | "deny") => (tag ? { [`data-${tag}-action`]: answer } : {});

export function DenyButton({ tag, stacked = false, onClick, children }: Answer & { stacked?: boolean }) {
  return <Button {...marked(tag, "deny")} data-approval-deny="" look={phoneApp() && !stacked ? "secondary" : "quiet"} size="card" onClick={onClick}>{children}</Button>;
}

export function AllowButton({ tag, menu, arrowSpace, disabled, onClick, children }: Answer & { menu?: ReactNode; arrowSpace?: ArrowSpace; disabled?: boolean }) {
  return (
    <span className={cn("inline-flex shrink-0", !menu && arrowSpace === "beside" && "ps-[18px] touch:ps-9")}>
      <Button {...marked(tag, "allow")} data-approval-allow="" look="primary" size="card" joinsMenu={menu ? true : arrowSpace === "inside" && "later"} disabled={disabled} onClick={onClick}>{children}</Button>
      {menu}
    </span>
  );
}

export function WaysToAllow({ rows }: { rows: readonly MenuRow[] }) {
  return (
    <Menu label={t("approval.allowAll.more")} rows={rows} side="top" wide>
      <MenuTrigger render={<MenuArrow label={t("approval.allowAll.more")} />} />
    </Menu>
  );
}
