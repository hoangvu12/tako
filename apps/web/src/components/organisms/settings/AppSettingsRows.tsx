import { useEffect, useState } from "react";
import { api, useStore, type ConfigStatus } from "@/state/store";
import { useDeviceApi } from "@/lib/other-device";
import { compactIdleChatsEnabled, quickUpdatesEnabled, skillAuthoringEnabled } from "@/lib/feature-flags";
import { localeChoices } from "@/locales";
import type { LocaleKey } from "@/locales";
import { activeLocale, t, tOptional, tPreferred } from "@/lib/i18n";
import { Switch } from "@/components/atoms/Switch";
import { SIMPLE_CARD, SettingRow } from "@/components/molecules/SettingsPrimitives";
import { SEND_KEYS, sendKeyLabel, setSendKey, useSendKey } from "@/lib/send-key";
import { setFollowUpDefault, useFollowUpDefault } from "@/lib/follow-up";
import { effectiveLanguage, setLanguageChoice, useLanguageChoice } from "@/lib/language-preference";
import { SegmentedControl } from "@/components/atoms/SegmentedControl";
import { Dropdown } from "@/components/molecules/Dropdown";
import { TALKING_STYLES, talkingStyleOf } from "../../../../../../packages/shared/talking-style";
import { friendlyError } from "@/lib/plain-error";
import {
  setSidebarBotOrder, setSidebarNeedsYou, useSidebarBotOrder, useSidebarNeedsYou,
} from "@/lib/sidebar-preferences";

export function useConfigSave(failed: LocaleKey, send = api) {
  const { dispatch } = useStore();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const save = async (patch: Record<string, unknown>) => {
    if (saving) return;
    setSaving(true);
    setError("");
    await send("/api/config", { method: "PATCH", body: JSON.stringify(patch) })
      .then((config: ConfigStatus) => dispatch({ type: "configStatus", config }))
      .catch((cause: unknown) => setError(friendlyError(cause, t(failed))))
      .finally(() => setSaving(false));
  };
  return { saving, save, message: error ? <p role="alert" className="text-danger">{error}</p> : null };
}

export function TalkingStyleRow() {
  const { state, dispatch } = useStore();
  const [saving, setSaving] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState("");
  const save = async (value: string) => {
    if (saving) return;
    setSaving(true);
    setPending(talkingStyleOf(value));
    setError("");
    await api("/api/config", { method: "PATCH", body: JSON.stringify({ talkingStyle: talkingStyleOf(value) }) })
      .then((config: ConfigStatus) => dispatch({ type: "configStatus", config }))
      .catch((cause: unknown) => {
        setPending(null);
        setError(friendlyError(cause, t("settings.talkingStyle.error")));
      })
      .finally(() => setSaving(false));
  };
  const saved = talkingStyleOf(state.config?.talkingStyle);
  useEffect(() => { if (pending === saved) setPending(null); }, [pending, saved]);
  return (
    <SettingRow icon="chat-bubbles" title={t("settings.talkingStyle.title")} subtitle={tOptional("settings.docs.talkingStyle.hint")} message={error ? <p role="alert" className="text-danger">{error}</p> : null}>
      <SegmentedControl
        value={pending ?? saved}
        label={t("settings.talkingStyle.title")}
        options={TALKING_STYLES.map((style) => ({ value: style, label: t(`settings.talkingStyle.${style}`) }))}
        onValueChange={(style) => void save(style)}
      />
    </SettingRow>
  );
}

export function QuickUpdatesRow() {
  const { state } = useStore();
  const enabled = quickUpdatesEnabled(state.config);
  const { save, message } = useConfigSave("settings.quickUpdates.error");
  return (
    <SettingRow
      icon="lightning"
      title={t("settings.quickUpdates.title")}
      subtitle={tPreferred("settings.docs.quickUpdates.hint", "settings.quickUpdates.subtitle")}
      message={message}
    >
      <Switch
        checked={enabled}
        aria-label={t("settings.quickUpdates.title")}
        onCheckedChange={(quickUpdates) => save({ features: { quickUpdates } })}
      />
    </SettingRow>
  );
}

export function CompactIdleChatsRow() {
  const { state } = useStore();
  const enabled = compactIdleChatsEnabled(state.config);
  const { save, message } = useConfigSave("settings.compactIdleChats.error");
  return (
    <SettingRow
      icon="arrows-contract-simple"
      title={t("settings.compactIdleChats.title")}
      subtitle={t("settings.compactIdleChats.subtitle")}
      message={message}
    >
      <Switch
        checked={enabled}
        aria-label={t("settings.compactIdleChats.title")}
        onCheckedChange={(compactIdleChats) => save({ features: { compactIdleChats } })}
      />
    </SettingRow>
  );
}

export function LanguageRow() {
  const { state } = useStore();
  const current = effectiveLanguage(useLanguageChoice(), state.config?.language);

  return (
    <SettingRow
      icon="globe"
      title={t("settings.language.title")}
      subtitle={activeLocale() === "en" ? tOptional("settings.docs.language.hint") : t("settings.simple.language.partial")}
    >
      <Dropdown
        value={current}
        label={t("settings.language.title")}
        options={[{ value: "", label: t("settings.simple.language.system") }, ...localeChoices.map(({ code, label }) => ({ value: code, label }))]}
        onValueChange={(choice) => setLanguageChoice(choice)}
      />
    </SettingRow>
  );
}

export function SendKeyRow() {
  const sendKey = useSendKey();
  return (
    <SettingRow icon="keyboard" title={t("settings.sendKey.title")} subtitle={tOptional("settings.docs.sendKey.hint", { key: sendKeyLabel("mod-enter") })}>
      <SegmentedControl
        value={sendKey}
        label={t("settings.sendKey.title")}
        options={SEND_KEYS.map((mode) => ({ value: mode, label: sendKeyLabel(mode) }))}
        onValueChange={setSendKey}
      />
    </SettingRow>
  );
}

export function BotOrderRow() {
  const order = useSidebarBotOrder();
  return (
    <SettingRow icon="layers" title={t("settings.botOrder.title")} subtitle={t(order === "recent" ? "settings.botOrder.hint" : "settings.botOrder.hintCustom")}>
      <Dropdown value={order} label={t("settings.botOrder.title")} onValueChange={setSidebarBotOrder}
        options={[{ value: "recent", label: t("settings.botOrder.recent") }, { value: "custom", label: t("settings.botOrder.custom") }]} />
    </SettingRow>
  );
}

export function NeedsYouTopRow() {
  const shown = useSidebarNeedsYou();
  const title = t("settings.needsYouTop.title");
  return (
    <SettingRow icon="bell" title={title} subtitle={t("settings.needsYouTop.hint")}>
      <Switch checked={shown} aria-label={title} onCheckedChange={setSidebarNeedsYou} />
    </SettingRow>
  );
}

export function FollowUpRow() {
  const followUp = useFollowUpDefault();
  return (
    <SettingRow icon="layers" title={t("settings.followUp.title")} subtitle={tOptional("settings.docs.followUp.hint")}>
      <Dropdown
        value={followUp}
        label={t("settings.followUp.title")}
        options={[{ value: "steer", label: t("settings.followUp.steer") }, { value: "queue", label: t("settings.followUp.queue") }]}
        onValueChange={setFollowUpDefault}
      />
    </SettingRow>
  );
}

export function ExperimentalFeaturesRow() {
  const { state } = useStore();
  const api = useDeviceApi();
  const skillAuthoring = skillAuthoringEnabled(state.config);
  const { save, message } = useConfigSave("settings.experimental.error", api);

  return (
    <div data-settings-rows="" className={SIMPLE_CARD}>
      <SettingRow title={t("settings.experimental.skillAuthoring")} message={message}>
        <Switch
          checked={skillAuthoring}
          aria-label={t("settings.experimental.skillAuthoringAria")}
          onCheckedChange={(on) => save({ features: { skillAuthoring: on } })}
        />
      </SettingRow>
    </div>
  );
}

