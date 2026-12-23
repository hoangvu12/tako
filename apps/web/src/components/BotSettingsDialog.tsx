import { useEffect, useRef, type ReactNode } from "react";

import { useStore, type Bot } from "@/state/store";
import { useBotSettingsDerived } from "./bot-settings/useBotSettingsDerived";
import { BotPanel } from "./bot-panel/PanelShell";
import { BOT_PANEL_ID, SIDE_PANEL_CLS } from "./bot-panel/side-panel";
import { COMPOSER_FIELD, emptyComposerField, escapeIsUnclaimed, underPanel } from "@/lib/composer-focus";
import { phoneApp } from "@/lib/store-app";
import { useOwnerRecord } from "@/lib/owner-record";
import { t } from "@/lib/i18n";
import { OwnerRecordNotice } from "./FromOwner";
import { OnBotDevice } from "./OnBotDevice";
import { Icon } from "./Icon";
import { roundButtonCls } from "./bot-panel/rows";

/** What the panel that just unmounted would have handed focus back to, taken by the next bot's panel when it mounts. */
let focusHandoff: HTMLElement | null = null;

interface BotSettingsProps {
  bot: Bot;
  /** Other tabs stand beside it, so it has no close button of its own. */
  besideTabs?: boolean;
  lead?: ReactNode;
}

export function BotSettingsDialog(props: BotSettingsProps) {
  return <OnBotDevice of={props.bot}><BotSettingsPanel {...props} /></OnBotDevice>;
}

function BotSettingsPanel({ bot, besideTabs = false, lead }: BotSettingsProps) {
  const { state, dispatch } = useStore();
  const section = state.botSettingsSection;
  const derived = useBotSettingsDerived(bot);
  const record = useOwnerRecord("bot", bot);
  const dialogRef = useRef<HTMLElement | null>(null);
  const collapsed = !state.botSettingsExpandAccordion;
  const linkedSection = !collapsed && !state.botSettingsExpandRemembered ? section : null;

  useEffect(() => {
    if (collapsed) return;
    dialogRef.current?.querySelector(`[data-bot-settings-section="${section}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [collapsed, section]);

  useEffect(() => {
    const inherited = focusHandoff;
    focusHandoff = null;
    const previousFocus = inherited ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const dialog = dialogRef.current;
    // opened, it takes focus; there because the person went to another chat, it leaves focus with the list or the chat box
    const wentToThisChat = inherited || previousFocus?.closest(`${COMPOSER_FIELD}, [data-sidebar]`);
    if (!wentToThisChat) dialog?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (dialog?.closest("[inert]")) return;
      const nested = dialog?.querySelector<HTMLElement>('[role="dialog"], [role="alertdialog"]');
      if (nested && nested.getClientRects().length > 0) return;
      // focus outside the panel: a dialog portalled to document.body, a field or a menu keeps the key; an Escape on the
      // conversation or a plain button still closes the panel
      if (dialog && event.target instanceof Node && !dialog.contains(event.target)) {
        const page = event.target === document.body || event.target === document.documentElement;
        // the chat box under a panel that covers the whole chat (a narrow window), or an empty one, has no use for it
        const covered = event.target instanceof Element && !page && (underPanel(event.target) || emptyComposerField(event.target));
        if (event.key !== "Escape" || !(covered || escapeIsUnclaimed(event.target as Element, page))) return;
      }
      // A popover or field inside that already handled this Escape keeps the panel open.
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        dispatch({ type: "toggleSettings", open: false });
      }
    };

    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      // swapped for the next bot's panel, it hands its return target on; a close returns focus only if it left with the
      // panel, since refocusing a row the person clicked away from scrolls the sidebar back to it
      focusHandoff = previousFocus;
      queueMicrotask(() => {
        if (focusHandoff !== previousFocus) return;
        focusHandoff = null;
        const active = document.activeElement;
        if (!active || active === document.body || dialog?.contains(active)) previousFocus?.focus();
      });
    };
  }, [dispatch]);

  const close = () => dispatch({ type: "toggleSettings", open: false });

  return (
    <aside
      ref={dialogRef}
      id={BOT_PANEL_ID}
      role={phoneApp() ? undefined : "dialog"}
      aria-labelledby={phoneApp() ? undefined : "bot-settings-title"}
      tabIndex={-1}
      className={SIDE_PANEL_CLS}
    >
      {record === "here" ? <BotPanel
        bot={bot}
        derived={derived}
        linkedSection={linkedSection}
        computerRequest={state.computerTabRequest}
        lead={lead}
        onClose={besideTabs ? undefined : close}
      /> : <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex h-[60px] shrink-0 items-center justify-between p-3">
          {lead}
          <button type="button" onClick={close} aria-label={t("botPanel.closePanel")} title={t("botPanel.closePanel")} className={roundButtonCls}>
            <Icon name="close" size={16} />
          </button>
        </div>
        <OwnerRecordNotice record={record} of={bot} />
      </div>}
    </aside>
  );
}
