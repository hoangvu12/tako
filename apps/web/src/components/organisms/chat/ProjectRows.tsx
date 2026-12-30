import { useState, type ReactNode } from "react";
import { ChevronDown, Folder } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { markOf, type ProjectGroup } from "@/lib/project-groups";
import type { WorkNode } from "@/lib/started-work";
import { Pressable } from "@/components/atoms/Pressable";
import { FoldTree, type TreeBranch } from "@/components/molecules/FoldTree";
import { MenuContextTrigger } from "@/components/molecules/Menu";
import { LIST_NAMES_AT, TREE_END } from "./ChildThreads";
import { WORK_STATE } from "./strip-rows";

export const projectKey = (id: string): string => `project:${id}`;

const FOLDER = "flex size-4 shrink-0 items-center justify-center text-ink-secondary";

export function ProjectRow({ group: { project, threads, current, unread }, menu, renameField, openId, children }: {
  group: ProjectGroup;
  menu: boolean;
  renameField: ReactNode;
  openId: string | undefined;
  children: (node: WorkNode, branch: TreeBranch | undefined) => ReactNode;
}) {
  const state = markOf(threads);
  const [open, setOpen] = useState(state !== undefined || current || unread);
  const mark = state && WORK_STATE[state];
  const folder = <span aria-hidden="true" className={FOLDER}><Folder size={14} /></span>;
  return (
    <>
      <MenuContextTrigger payload={projectKey(project.id)} disabled={Boolean(renameField)} role={menu ? "none" : "listitem"} data-project={project.id}
        className={cn("relative flex min-h-[34px] items-center rounded-field", renameField ? "ring-2 ring-focus" : "hover:bg-ink/[0.06] has-[:focus-visible]:bg-ink/[0.06] data-open:bg-ink/[0.05]", !renameField && !open && current && "bg-ink/[0.05]")}>
        {renameField
          ? <span className="flex min-h-[34px] min-w-0 flex-1 items-center gap-2 ps-2 touch:min-h-11">{folder}{renameField}</span>
          : <Pressable role={menu ? "menuitem" : undefined} aria-expanded={open} onClick={() => setOpen(!open)}
              className="flex min-h-[34px] min-w-0 flex-1 items-center gap-2 rounded-field ps-2 text-start text-label text-ink focus-visible:bg-transparent! focus-visible:bg-none! touch:min-h-11">
              {folder}
              <span dir="auto" className="min-w-0 truncate font-medium">{project.name}</span>
              <span className="shrink-0 text-ink-tertiary">{threads.length}</span>
              {!open && mark && <mark.Icon size={12} aria-label={mark.label()} className={cn("shrink-0", mark.iconClass)} />}
              {!open && unread && <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-accent" />}
              {!open && unread && <span className="sr-only">{t("sidebar.unread")}</span>}
              <span className={cn(TREE_END, "ms-auto text-ink-tertiary")}><ChevronDown size={12} aria-hidden="true" className={cn(open && "rotate-180")} /></span>
            </Pressable>}
      </MenuContextTrigger>
      {open && <FoldTree roots={threads} level={projectKey(project.id)} depth={1} nameInsetPx={LIST_NAMES_AT} label={t("projects.threads", { name: project.name })} openId={openId}>{children}</FoldTree>}
    </>
  );
}
