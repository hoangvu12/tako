import { createContext, use, useState, type MouseEvent, type ReactNode } from "react";
import { Link2, Link2Off, Pin } from "@/icons";
import { t } from "@/lib/i18n";
import { copyText } from "@/lib/copy-text";
import { threadLinkUrl } from "../../../../../../packages/shared/thread-link";
import { createMenuController, MenuRows, SharedMenu, type MenuController } from "@/components/molecules/Menu";

const LinkMenuController = createContext<MenuController<string> | null>(null);

export function ThreadLinkMenu({ thread, children }: { thread: { link?: string; assign: (link: string | null) => void } | null; children: ReactNode }) {
  const [controller] = useState(() => createMenuController<string>());
  return (
    <LinkMenuController value={thread && controller}>
      {children}
      {thread && (
        <SharedMenu controller={controller} label={(link) => link}>
          {(link) => {
            const assigned = thread.link === link;
            return <MenuRows rows={[
              { key: "assign", label: t(assigned ? "task.unassignLink" : "task.assignLink"), icon: assigned ? <Link2Off size={16} /> : <Pin size={16} />, onSelect: () => thread.assign(assigned ? null : link) },
              { key: "copy", label: t("task.copyLink"), icon: <Link2 size={16} />, onSelect: () => void copyText(link) },
            ]} />;
          }}
        </SharedMenu>
      )}
    </LinkMenuController>
  );
}

export function useThreadLinkMenu(href: string | undefined) {
  const controller = use(LinkMenuController);
  const url = threadLinkUrl(href);
  if (!controller || !url) return undefined;
  return (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    void controller.open({ payload: url, anchor: { x: event.clientX, y: event.clientY } });
  };
}
