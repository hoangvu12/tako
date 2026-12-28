import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { CircleAlert } from "@/icons";
import { t } from "@/lib/i18n";
import { modelsPageHere, openSettings } from "@/lib/open-settings";
import { putConfig } from "@/lib/sealed-send";
import { serverListeningReady } from "@/lib/speech";
import { voiceTestFailure } from "@/lib/voice-input/voice-test-failure";
import { currentVoiceDevice, onPhoneVoice, phoneVoice } from "@/lib/voice-input/device";
import { resolveEngine, systemEngineWhere, type VoiceDevice } from "@/lib/voice-input/engines";
import { listenOnce } from "@/lib/voice-input/listen-once";
import { setVoicePrefs, useVoicePrefs, type VoicePrefs } from "@/lib/voice-input/prefs";
import { voiceBridgeFor } from "@/lib/voice-input/select";
import { phoneApp } from "@/lib/store-app";
import { useStore, type Bot, type InstanceInfo } from "@/state/store";
import { useStorePart } from "@/state/store-part";
import { useStoreRef } from "@/state/store-ref";
import { useDesktopCapabilities } from "@/components/organisms/app-frame/DesktopCapabilities";
import { SwitchRow, useSubPage } from "@/components/molecules/ListRows";
import { OpenSystemSettings } from "@/components/organisms/permissions/OpenSystemSettings";
import { SettingRow, SettingsGroup, SettingsRows } from "@/components/molecules/SettingsPrimitives";
import { SettingsSelect } from "@/components/atoms/SettingsSelect";
import { READ_ALOUD_SERVICES } from "./VoiceSettings";
import { IdleRow, VoiceHome, voiceSubPage } from "@/components/organisms/voice/choose/VoicePages";

/** The AI connections that can write a one-off line: available, able to write in the background, not blocked by policy. */
export function cleanupConnections(instances: readonly InstanceInfo[]): InstanceInfo[] {
  return instances.filter((instance) => instance.snapshot.state === "available" && instance.capabilities?.backgroundText !== false);
}

/** "default": the platform has no permission to read (Windows), and dictation listens on the default microphone. */
export type MicState = "granted" | "denied" | "prompt" | "default" | "unknown";

export function micStateFrom(raw: string | undefined): MicState {
  if (raw === "granted") return "granted";
  if (raw === "denied" || raw === "restricted") return "denied";
  if (raw === "not-determined" || raw === "prompt") return "prompt";
  if (raw === "unsupported") return "default";
  return "unknown";
}

/** The device voice runs on, read again when the desktop's capabilities arrive and when the phone registers itself. */
function useVoiceDevice(): VoiceDevice {
  useDesktopCapabilities();
  useSyncExternalStore(onPhoneVoice, phoneVoice, () => null);
  return currentVoiceDevice();
}

/** The microphone's permission on this device, read again when the window comes back to the front. Null where the
 * platform cannot tell. */
let micStateSeenLast: MicState | null = null;
function readMicState(seen: (state: MicState) => void, changes?: (status: PermissionStatus) => void): void {
  const desktop = typeof window === "undefined" ? undefined : window.takoDesktop;
  if (!phoneVoice() && typeof desktop?.permStatus === "function") {
    desktop.permStatus().then((found) => seen(micStateFrom(found.mic)), () => seen("unknown"));
  } else if (typeof navigator !== "undefined" && navigator.permissions?.query) {
    navigator.permissions.query({ name: "microphone" as PermissionName }).then((found) => {
      seen(micStateFrom(found.state));
      changes?.(found);
    }, () => {});
  }
}
readMicState((state) => { micStateSeenLast = state; });

function useMicPermission(): { state: MicState | null; refresh: () => void } {
  const [state, show] = useState(micStateSeenLast);
  const setState = (seen: MicState) => { micStateSeenLast = seen; show(seen); };
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    let status: PermissionStatus | null = null;
    readMicState((seen) => { if (live) setState(seen); }, (found) => {
      if (!live) return;
      status = found;
      found.onchange = () => { if (live) setState(micStateFrom(found.state)); };
    });
    const onFocus = () => setTick((value) => value + 1);
    window.addEventListener("focus", onFocus);
    return () => {
      live = false;
      if (status) status.onchange = null;
      window.removeEventListener("focus", onFocus);
    };
  }, [tick]);
  return { state, refresh: () => setTick((value) => value + 1) };
}

function MicrophoneRow({ device }: { device: VoiceDevice }) {
  const { state, refresh } = useMicPermission();
  if (state !== "denied" && state !== "prompt") return null;
  const desktop = device.kind === "desktop" ? window.takoDesktop : undefined;
  const phoneSettings = device.kind === "phone" ? phoneVoice()?.openSettings : undefined;
  const action = state === "prompt" && typeof desktop?.permRequestMic === "function"
    ? <button type="button" className="ui-button" onClick={() => void desktop.permRequestMic().catch(() => false).then(refresh)}>{t("settings.voice.mic.allow")}</button>
    : state === "denied" && desktop ? <OpenSystemSettings pane="mic" />
      : state === "denied" && phoneSettings ? <button type="button" className="ui-button" onClick={() => void phoneSettings().catch(() => {})}>{t("settings.voice.mic.openSettings")}</button>
        : null;
  return (
    <SettingRow title={t("settings.voice.mic")} subtitle={state === "denied" ? t("settings.voice.mic.deniedHint") : undefined}>
      <span className="flex flex-wrap items-center justify-end gap-2">
        <span data-voice-mic={state} data-panel-value="" className="flex items-center gap-1 text-[13px] leading-[18px] text-ink-secondary">
          {state === "denied" && <CircleAlert size={13} aria-hidden="true" className="text-danger" />}
          {t(`settings.voice.mic.${state}`)}
        </span>
        {action}
      </span>
    </SettingRow>
  );
}

/** Three seconds through the engine in use, the words it heard shown under the row. Runs only when pressed. */
function TestRow({ prefs, device, serverListens }: { prefs: VoicePrefs; device: VoiceDevice; serverListens: boolean }) {
  const [listening, setListening] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: ReactNode } | null>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  const run = async () => {
    if (running.current) return;
    const engine = resolveEngine(device, serverListens);
    const where = systemEngineWhere(device);
    const bridge = voiceBridgeFor(engine);
    if (!bridge) {
      setResult({ ok: false, text: voiceTestFailure({ code: 2, reason: "recognizer-unavailable" }, engine, where) });
      return;
    }
    const controller = new AbortController();
    running.current = controller;
    setListening(true);
    setResult(null);
    const heard = await listenOnce(bridge, { signal: controller.signal, ...(prefs.language ? { locale: prefs.language } : {}) });
    running.current = null;
    if (controller.signal.aborted) return;
    setListening(false);
    if (heard.ok) setResult({ ok: true, text: t("settings.voice.testHeard", { text: heard.text }) });
    else setResult({ ok: false, text: heard.end.reason === "no-words" ? t("settings.voice.testNothing") : voiceTestFailure(heard.end, engine, where) });
  };

  return (
    <SettingRow
      title={t("settings.voice.test")}
      subtitle={t("settings.voice.testHint")}
      message={(listening || result) && (
        <p role="status" data-voice-test-result={listening ? "listening" : result?.ok ? "ok" : "failed"}
          className={`flex gap-1.5 text-[13px] leading-[18px] ${result && !result.ok ? "text-danger" : "text-ink-secondary"} [overflow-wrap:anywhere]`}>
          {result && !result.ok && <CircleAlert size={13} aria-hidden="true" className="mt-0.5 shrink-0" />}
          <span>{listening ? t("settings.voice.testListening") : result?.text}</span>
        </p>
      )}
    >
      <button type="button" data-voice-test="" className="ui-button" disabled={listening} onClick={() => void run()}>
        {listening ? t("settings.voice.testListening") : t("settings.voice.testStart")}
      </button>
    </SettingRow>
  );
}

function CleanupRows({ prefs }: { prefs: VoicePrefs }) {
  const { state, dispatch } = useStore();
  const canOpenModels = modelsPageHere();
  const connections = cleanupConnections(state.instances ?? []);
  const chosen = connections.find((instance) => instance.instanceId === prefs.cleanup.instanceId);
  const models = chosen?.models.options.filter((option) => !option.orgBlocked) ?? [];
  return (
    <>
      <SwitchRow
        data-panel-row="voice-cleanup"
        title={t("settings.voice.cleanup")}
        hint={t("settings.voice.cleanupHint")}
        checked={prefs.cleanup.on}
        onChange={() => setVoicePrefs((current) => ({ cleanup: { ...current.cleanup, on: !current.cleanup.on } }))}
      />
      {prefs.cleanup.on && !connections.length && (
        <SettingRow title={t("settings.voice.cleanupAi")} subtitle={t(canOpenModels ? "settings.voice.cleanupNone" : "settings.voice.cleanupNoneElsewhere")}>
          {canOpenModels && <button type="button" className="ui-button" onClick={() => dispatch(openSettings("models"))}>{t("settings.voice.cleanupOpenModels")}</button>}
        </SettingRow>
      )}
      {prefs.cleanup.on && connections.length > 0 && (
        <SettingRow title={t("settings.voice.cleanupAi")}>
          <SettingsSelect
            data-settings-select="voice-cleanup-ai"
            aria-label={t("settings.voice.cleanupAi")}
            value={chosen?.instanceId ?? ""}
            options={[{ value: "", label: t("settings.voice.cleanupAuto") }, ...connections.map((instance) => ({ value: instance.instanceId, label: instance.displayName }))]}
            onChange={(event) => setVoicePrefs({ cleanup: { on: true, instanceId: event.target.value, model: "" } })}
          />
        </SettingRow>
      )}
      {prefs.cleanup.on && chosen && models.length > 0 && (
        <SettingRow title={t("settings.voice.cleanupModel")}>
          <SettingsSelect
            data-settings-select="voice-cleanup-model"
            aria-label={t("settings.voice.cleanupModel")}
            value={models.some((option) => option.id === prefs.cleanup.model) ? prefs.cleanup.model : ""}
            options={[{ value: "", label: t("settings.voice.cleanupQuick") }, ...models.map((option) => ({ value: option.id, label: option.label }))]}
            onChange={(event) => setVoicePrefs((current) => ({ cleanup: { ...current.cleanup, model: event.target.value } }))}
          />
        </SettingRow>
      )}
    </>
  );
}

function ReadAloudRows() {
  const { state, dispatch } = useStore();
  const store = useStoreRef();
  const service = state.config?.tts?.provider;
  const forAll = (patch: Partial<Pick<Bot, "speakReplies" | "voiceNotes">>) => {
    for (const bot of store.state().bots) dispatch({ type: "updateBot", botId: bot.id, patch });
  };
  const noBots = useStorePart(({ bots }) => bots.length === 0);
  const reads = useStorePart(({ bots }) => bots.length > 0 && bots.every((bot) => bot.speakReplies));
  const notes = useStorePart(({ bots }) => bots.every((bot) => bot.voiceNotes !== false));
  const services = READ_ALOUD_SERVICES.map((option) => ({ value: option.value as string, label: option.label() }));
  return (
    <>
      <SwitchRow data-panel-row="voice-read-replies" title={t("voice.readReplies")} hint={t("voice.settings.read.repliesHint")} checked={reads} disabled={noBots}
        onChange={() => forAll({ speakReplies: !reads })} />
      <SwitchRow data-panel-row="voice-notes" title={t("voice.notes")} hint={t("voice.settings.read.notesHint")} checked={notes} disabled={noBots}
        onChange={() => forAll({ voiceNotes: !notes })} />
      <SettingRow title={t("voice.settings.read.with")}>
        <SettingsSelect
          data-settings-select="voice-read-with"
          aria-label={t("voice.settings.read.with")}
          value={service ?? ""}
          options={service && services.some((option) => option.value === service) ? services : [{ value: service ?? "", label: service === "system" ? t("voice.macBuiltIn") : t("voice.use.none"), disabled: true }, ...services]}
          onChange={(event) => void putConfig({ tts: { provider: event.target.value } }).then((config) => dispatch({ type: "configStatus", config }))}
        />
      </SettingRow>
    </>
  );
}

export function VoiceInputSettings() {
  return voiceSubPage(useSubPage().at) ?? <VoiceMainPage />;
}

function VoiceMainPage() {
  const device = useVoiceDevice();
  const prefs = useVoicePrefs();
  const serverListens = serverListeningReady(useStore().state.config);
  return (
    <VoiceHome>
      {!phoneApp() && (
        <>
          <SettingsGroup label={t("settings.voice.mic")} block="voice-microphone">
            <SettingsRows>
              <MicrophoneRow device={device} />
              <TestRow prefs={prefs} device={device} serverListens={serverListens} />
            </SettingsRows>
          </SettingsGroup>
          <SettingsGroup block="voice-cleanup">
            <SettingsRows>
              <CleanupRows prefs={prefs} />
            </SettingsRows>
          </SettingsGroup>
        </>
      )}
      <SettingsGroup block="voice-calls">
        <SettingsRows>
          <IdleRow />
        </SettingsRows>
      </SettingsGroup>
      <SettingsGroup label={t("voice.settings.read.title")} block="voice-read-aloud">
        <SettingsRows>
          <ReadAloudRows />
        </SettingsRows>
      </SettingsGroup>
    </VoiceHome>
  );
}
