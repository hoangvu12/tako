import { useState, type RefObject } from "react";

import { Icon } from "@/components/atoms/icons/Icon";
import { ConfirmDialog } from "@/components/molecules/ConfirmDialog";
import { MenuRows, SharedMenu, type MenuRow } from "@/components/molecules/Menu";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { userSectionName } from "@/lib/sidebar-layout";
import { useStoreRef } from "@/state/store-ref";
import { sayAboutBots } from "./bot-archive";
import { deleteDepartment } from "./bot-sections";
import { sectionLabel } from "./section-label";
import { sectionMenu } from "./SidebarSectionHeader";

export function SidebarSectionMenu({ order, onMove, onRename, sidebarRef }: {
  order: readonly string[];
  onMove: (id: string, direction: -1 | 1) => void;
  onRename: (section: string) => void;
  sidebarRef: RefObject<HTMLElement | null>;
}) {
  const { dispatch } = useStoreRef();
  const [leaving, setLeaving] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const rowsOf = (id: string): MenuRow[] => {
    const name = userSectionName(id);
    const at = order.indexOf(id);
    const moves: MenuRow[] = [
      { key: "up", label: t("sidebar.grok.moveUp"), icon: <Icon name="arrow-up" size={16} />, disabled: at <= 0, onSelect: () => onMove(id, -1) },
      { key: "down", label: t("sidebar.grok.moveDown"), icon: <Icon name="arrow-down" size={16} />, disabled: at < 0 || at >= order.length - 1, onSelect: () => onMove(id, 1) },
    ];
    if (name === null) return moves;
    return [
      { key: "rename", label: t("sidebar.grok.rename"), icon: <Icon name="pencil" size={16} />, onSelect: () => onRename(name) },
      ...moves,
      { key: "delete", label: t("sidebar.grok.delete"), icon: <Icon name="trash" size={16} />, danger: true, startsGroup: true, onSelect: () => setLeaving(name) },
    ];
  };

  const remove = async (section: string) => {
    setIsDeleting(true);
    try {
      await deleteDepartment(dispatch, section);
      setLeaving(null);
    } catch (cause) {
      sayAboutBots(friendlyError(cause), "error");
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <>
      <SharedMenu controller={sectionMenu} label={sectionLabel}>
        {(id) => <MenuRows rows={rowsOf(id)} />}
      </SharedMenu>
      <ConfirmDialog open={leaving !== null} title={t("sidebar.grok.deleteSectionTitle", { name: leaving ?? "" })}
        body={t("sidebar.grok.deleteSectionBody")} confirmLabel={t("sidebar.grok.delete")} returnFocusRef={sidebarRef}
        pending={isDeleting}
        onCancel={() => { if (!isDeleting) setLeaving(null); }}
        onConfirm={() => { if (leaving !== null && !isDeleting) void remove(leaving); }} />
    </>
  );
}
