import { useEffect, useState } from "react";
import { api, useStore, type ConfigStatus } from "@/state/store";
import { useDeviceApi } from "@/lib/other-device";
import { compactIdleChatsEnabled, quickUpdatesEnabled, skillAuthoringEnabled } from "@/lib/feature-flags";
import { localeChoices } from "@/locales";
import type { LocaleKey } from "@/locales";
import { activeLocale, t, tOptional, tPreferred } from "@/lib/i18n";
import { SIMPLE_CARD, SettingRow, Switch } from "./SettingsPrimitives";
import { effortLabel } from "./ModelPicker";
import { EFFORT_LEVELS, isEffortLevel } from "../../../../packages/shared/wire";
import { parseSendKey, SEND_KEYS, sendKeyLabel, setSendKey, useSendKey } from "@/lib/send-key";
import { parseFollowUpDefault, setFollowUpDefault, useFollowUpDefault } from "@/lib/follow-up";
import { effectiveLanguage, setLanguageChoice, useLanguageChoice } from "@/lib/language-preference";
import { SettingsSelect } from "./SettingsSelect";
import { TALKING_STYLES, talkingStyleOf } from "../../../../packages/shared/talking-style";
import { friendlyError } from "@/lib/plain-error";
import {
  parseSidebarBotOrder, setSidebarBotOrder, setSidebarNeedsYou, useSidebarBotOrder, useSidebarNeedsYou,
} from "@/lib/sidebar-preferences";

export function useConfigSave(failed: LocaleKey, send = api) {
  const { dispatch } = useStore();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const save = async (patch: Record<string, unknown>) => {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const config: ConfigStatus = await send("/api/config", { method: "PATCH", body: JSON.stringify(patch) });
      dispatch({ type: "configStatus", config });
    } catch (cause) {
      setError(friendlyError(cause, t(failed)));
    } finally {
      setSaving(false);
    }
  };
  return { saving, save, message: error ? <p role="alert" className="text-danger">{error}</p> : null };
}

export function NewBotEffortRow() {
  const { state } = useStore();
  const current = state.config?.newBots?.effort ?? "";
  const { saving, save, message } = useConfigSave("settings.newBotEffort.error");

  return (
    <SettingRow
      title={t("settings.newBotEffort.title")}
      message={message}
    >
      <SettingsSelect
        value={current}
        disabled={saving}
        aria-label={t("settings.newBotEffort.title")}
        onChange={(event) => void save({ newBots: { effort: isEffortLevel(event.target.value) ? event.target.value : null } })}
      >
        <option value="">{t("settings.newBotEffort.default")}</option>
        {EFFORT_LEVELS.map((level) => (
          <option key={level} value={level}>
            {effortLabel(level)}
          </option>
        ))}
      </SettingsSelect>
    </SettingRow>
  );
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
    try {
      const config: ConfigStatus = await api("/api/config", { method: "PATCH", body: JSON.stringify({ talkingStyle: talkingStyleOf(value) }) });
      dispatch({ type: "configStatus", config });
    } catch (cause) {
      setPending(null);
      setError(friendlyError(cause, t("settings.talkingStyle.error")));
    } finally {
      setSaving(false);
    }
  };
  const saved = talkingStyleOf(state.config?.talkingStyle);
  useEffect(() => { if (pending === saved) setPending(null); }, [pending, saved]);
  return (
    <SettingRow icon="chat-bubbles" title={t("settings.talkingStyle.title")} subtitle={tOptional("settings.docs.talkingStyle.hint")} message={error ? <p role="alert" className="text-danger">{error}</p> : null}>
      <SettingsSelect
        variant="segmented"
        value={pending ?? saved}
        aria-label={t("settings.talkingStyle.title")}
        data-settings-select="talking-style"
        options={TALKING_STYLES.map((style) => ({ value: style, label: t(`settings.talkingStyle.${style}`) }))}
        onChange={(event) => void save(event.target.value)}
      />
    </SettingRow>
  );
}

export function QuickUpdatesRow() {
  const { state } = useStore();
  const enabled = quickUpdatesEnabled(state.config);
  const { saving, save, message } = useConfigSave("settings.quickUpdates.error");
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
        disabled={saving}
        onClick={() => void save({ features: { quickUpdates: !enabled } })}
      />
    </SettingRow>
  );
}

export function CompactIdleChatsRow() {
  const { state } = useStore();
  const enabled = compactIdleChatsEnabled(state.config);
  const { saving, save, message } = useConfigSave("settings.compactIdleChats.error");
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
        disabled={saving}
        onClick={() => void save({ features: { compactIdleChats: !enabled } })}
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
      <SettingsSelect
        value={current}
        aria-label={t("settings.language.title")}
        onChange={(event) => setLanguageChoice(event.target.value)}
      >
        <option value="">{t("settings.simple.language.system")}</option>
        {localeChoices.map(({ code, label }) => (
          <option key={code} value={code}>
            {label}
          </option>
        ))}
      </SettingsSelect>
    </SettingRow>
  );
}

export function SendKeyRow() {
  const sendKey = useSendKey();
  return (
    <SettingRow icon="keyboard" title={t("settings.sendKey.title")} subtitle={tOptional("settings.docs.sendKey.hint", { key: sendKeyLabel("mod-enter") })}>
      <SettingsSelect
        variant="segmented"
        value={sendKey}
        aria-label={t("settings.sendKey.title")}
        onChange={(event) => setSendKey(parseSendKey(event.target.value))}
      >
        {SEND_KEYS.map((mode) => (
          <option key={mode} value={mode}>{sendKeyLabel(mode)}</option>
        ))}
      </SettingsSelect>
    </SettingRow>
  );
}

export function BotOrderRow() {
  const order = useSidebarBotOrder();
  return (
    <SettingRow icon="layers" title={t("settings.botOrder.title")} subtitle={t(order === "recent" ? "settings.botOrder.hint" : "settings.botOrder.hintCustom")}>
      <SettingsSelect value={order} aria-label={t("settings.botOrder.title")} onChange={(event) => setSidebarBotOrder(parseSidebarBotOrder(event.target.value))}>
        <option value="recent">{t("settings.botOrder.recent")}</option>
        <option value="custom">{t("settings.botOrder.custom")}</option>
      </SettingsSelect>
    </SettingRow>
  );
}

export function NeedsYouTopRow() {
  const shown = useSidebarNeedsYou();
  const title = t("settings.needsYouTop.title");
  return (
    <SettingRow icon="bell" title={title} subtitle={t("settings.needsYouTop.hint")}>
      <Switch checked={shown} aria-label={title} onClick={() => setSidebarNeedsYou(!shown)} />
    </SettingRow>
  );
}

export function FollowUpRow() {
  const followUp = useFollowUpDefault();
  return (
    <SettingRow icon="layers" title={t("settings.followUp.title")} subtitle={tOptional("settings.docs.followUp.hint")}>
      <SettingsSelect
        value={followUp}
        aria-label={t("settings.followUp.title")}
        onChange={(event) => setFollowUpDefault(parseFollowUpDefault(event.target.value))}
      >
        <option value="steer">{t("settings.followUp.steer")}</option>
        <option value="queue">{t("settings.followUp.queue")}</option>
      </SettingsSelect>
    </SettingRow>
  );
}

export function ExperimentalFeaturesRow() {
  const { state } = useStore();
  const api = useDeviceApi();
  const skillAuthoring = skillAuthoringEnabled(state.config);
  const { saving, save, message } = useConfigSave("settings.experimental.error", api);

  return (
    <div data-settings-rows="" className={SIMPLE_CARD}>
      <SettingRow title={t("settings.experimental.skillAuthoring")} message={message}>
        <Switch
          checked={skillAuthoring}
          aria-label={t("settings.experimental.skillAuthoringAria")}
          disabled={saving}
          onClick={() => void save({ features: { skillAuthoring: !skillAuthoring } })}
        />
      </SettingRow>
    </div>
  );
}

