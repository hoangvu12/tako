import { useRef } from "react";

import { Dialog } from "@/components/molecules/Dialog";
import { Popover } from "@/components/molecules/Popover";
import { opensAsDrawer, WindowPresence } from "@/components/molecules/Window";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import type { AvatarPatch } from "./avatar-editing";
import { PanelAvatarEditor } from "./panel-screens";

interface AvatarPopoverProps {
  bot: Bot;
  open: boolean;
  onPatch: (patch: AvatarPatch) => void;
  onClose: (refocus: boolean) => void;
}

export function AvatarPopover(props: AvatarPopoverProps) {
  return opensAsDrawer() ? <AvatarDrawer {...props} /> : <AvatarCard {...props} />;
}

function AvatarDrawer({ bot, open, onPatch, onClose }: AvatarPopoverProps) {
  return (
    <WindowPresence>
      {open && (
        <Dialog key="avatar" size="page" title={t("botPanel.avatar.edit")} data-panel-avatar-editor="" onClose={() => onClose(true)}>
          <PanelAvatarEditor bot={bot} onPatch={onPatch} onClose={() => onClose(true)} />
        </Dialog>
      )}
    </WindowPresence>
  );
}

function AvatarCard({ bot, open, onPatch, onClose }: AvatarPopoverProps) {
  const underTheAvatar = useRef<HTMLSpanElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  return (
    <>
      <span ref={underTheAvatar} aria-hidden="true" className="pointer-events-none absolute -inset-x-[5px] top-0 h-[72px]" />
      {open && <div ref={scrim} aria-hidden="true" data-panel-scrim onMouseDown={(event) => event.preventDefault()} onClick={() => onClose(true)} className="fixed inset-0 z-20 transition-opacity duration-fast starting:opacity-0" />}
      <Popover
        open={open}
        onClose={onClose}
        anchor={underTheAvatar}
        alsoInside={scrim}
        sheet={sheet}
        align="center"
        label={t("botPanel.avatar.edit")}
        initialFocus={() => sheet.current?.querySelector<HTMLElement>("[aria-pressed=true]") ?? null}
        data-panel-avatar-editor=""
        className="w-(--anchor-width)"
      >
        <PanelAvatarEditor bot={bot} onPatch={onPatch} onClose={() => onClose(true)} />
      </Popover>
    </>
  );
}
