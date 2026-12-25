import { useEffect, useRef } from "react";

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

let focusHandoff: HTMLElement | null = null;

export function BotSettingsDialog({ bot }: { bot: Bot }) {
  return <OnBotDevice of={bot}><BotSettingsPanel bot={bot} /></OnBotDevice>;
}

function BotSettingsPanel({ bot }: { bot: Bot }) {
  const { state, dispatch } = useStore();
  const section = state.botSettingsSection;
  const derived = useBotSettingsDerived(bot);
  const record = useOwnerRecord(bot);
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
    const arrivedFromAnotherChat = inherited || previousFocus?.closest(`${COMPOSER_FIELD}, [data-sidebar]`);
    if (!arrivedFromAnotherChat) dialog?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (dialog?.closest("[inert]")) return;
      const nested = dialog?.querySelector<HTMLElement>('[role="dialog"], [role="alertdialog"]');
      if (nested && nested.getClientRects().length > 0) return;
      if (dialog && event.target instanceof Node && !dialog.contains(event.target)) {
        const page = event.target === document.body || event.target === document.documentElement;
        const covered = event.target instanceof Element && !page && (underPanel(event.target) || emptyComposerField(event.target));
        if (event.key !== "Escape" || !(covered || escapeIsUnclaimed(event.target as Element, page))) return;
      }
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        dispatch({ type: "toggleSettings", open: false });
      }
    };

    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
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
        onClose={close}
      /> : <div className="flex min-h-0 flex-1 flex-col">
        {phoneApp() && <div className="flex h-[60px] shrink-0 items-center justify-end p-3">
          <button type="button" onClick={close} aria-label={t("botPanel.closePanel")} title={t("botPanel.closePanel")} className={roundButtonCls}>
            <Icon name="close" size={16} />
          </button>
        </div>}
        <OwnerRecordNotice record={record} of={bot} />
      </div>}
    </aside>
  );
}
