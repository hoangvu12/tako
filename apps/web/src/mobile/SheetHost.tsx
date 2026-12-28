import { botAccentScope } from "@/lib/bot-accent";
import { Suspense, useEffect, useRef } from "react";
import { useStore, type Action } from "@/state/store";
import { BotSettingsDialog } from "@/components/organisms/app-frame/lazy-screens";
import { t } from "@/lib/i18n";
import { ModelRowSlot } from "@/components/organisms/bot-panel/model-row-slot";
import { PhoneModelRow } from "./PhoneModelRow";
import { Sheet } from "./Sheet";
import type { MobileSheet, OpenSheet } from "./sheets";
import { SHEET_PAGES } from "./sheets/registry";
import "./sheets/sheets.css";

export const panelOwner = (sheet: MobileSheet) => sheet.kind === "profile" ? sheet.id : sheet.kind === "computer" ? sheet.botId : null;

export function panelOpenAction(sheet: MobileSheet): Action | null {
  if (sheet.kind === "computer") return { type: "toggleComputer", open: true, botId: sheet.botId };
  if (sheet.kind === "profile") return { type: "toggleSettings", open: true, botId: sheet.id };
  return null;
}

function PanelSheet({ sheet, open, onClose }: { sheet: Extract<MobileSheet, { kind: "profile" | "computer" }>; open: boolean; onClose: () => void }) {
  const { state, dispatch } = useStore();
  const id = panelOwner(sheet);
  const bot = state.bots.find((b) => b.id === id);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (!bot) return;
    if (state.settingsOpen) wasOpen.current = true;
    else if (wasOpen.current && open) { wasOpen.current = false; onClose(); }
  }, [state.settingsOpen, bot, open, onClose]);
  useEffect(() => {
    if (open) return;
    wasOpen.current = false;
    if (state.settingsOpen) dispatch({ type: "toggleSettings", open: false });
  }, [open]);
  const { revealThread, dm } = state;
  const last = useRef({ revealThread, dm, open });
  useEffect(() => {
    const before = last.current;
    last.current = { revealThread, dm, open };
    if (open && before.open && (before.revealThread !== revealThread || dm && before.dm !== dm)) onClose();
  }, [revealThread, dm, open, onClose]);

  return (
    <Sheet
      open={open} onClose={onClose} full flush label={bot?.name ?? t("mobile.sheet.profile")} bodyClassName="mobile-panel-sheet"
    >
      <ModelRowSlot.Provider value={PhoneModelRow}>
        <Suspense fallback={null}>
          {bot ? <div {...botAccentScope(bot.color)} className="contents"><BotSettingsDialog key={`settings:${bot.id}`} bot={bot} /></div> : null}
        </Suspense>
      </ModelRowSlot.Provider>
    </Sheet>
  );
}

export function SheetHost({ sheet, open, onClose, onOwnerGone, onOpenSheet, onOpenChat }: {
  sheet: MobileSheet | null;
  open: boolean;
  onClose: () => void;
  onOwnerGone: (ownerId: string) => void;
  onOpenSheet: OpenSheet;
  onOpenChat: (id: string) => void;
}) {
  const { state } = useStore();
  const ownerId = sheet?.kind === "profile" ? sheet.id : sheet && "botId" in sheet ? sheet.botId : undefined;
  const goneOwner = state.hydrated && !state.bots.some((owner) => owner.id === ownerId) ? ownerId : undefined;
  useEffect(() => { if (open && goneOwner) { onClose(); onOwnerGone(goneOwner); } }, [open, goneOwner, onClose, onOwnerGone]);
  if (!sheet) return null;
  if (sheet.kind === "profile" || sheet.kind === "computer") return <PanelSheet sheet={sheet} open={open} onClose={onClose} />;
  const Page = SHEET_PAGES[sheet.kind];
  return <Page sheet={sheet as never} onClose={onClose} onOpenSheet={onOpenSheet} onOpenChat={onOpenChat} open={open} />;
}
