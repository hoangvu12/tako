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
import { useStore, type Bot, type ConfigStatus, type InstanceInfo } from "@/state/store";
import { Button } from "@/components/atoms/Button";
import { useDesktopCapabilities } from "@/components/organisms/app-frame/DesktopCapabilities";
import { SwitchRow, useSubPage } from "@/components/molecules/ListRows";
import { ModelOrAutomatic } from "@/components/organisms/model-picker/ModelOrAutomatic";
import { OpenSystemSettings } from "@/components/organisms/permissions/OpenSystemSettings";
import { SettingRow, SettingsGroup, SettingsRows } from "@/components/molecules/SettingsPrimitives";
import { Dropdown } from "@/components/molecules/Dropdown";
import { IdleRow, VoiceHome, voiceSubPage } from "@/components/organisms/voice/choose/VoicePages";

type ReadAloudService = Exclude<NonNullable<NonNullable<ConfigStatus["tts"]>["provider"]>, "system">;
const READ_ALOUD_SERVICES: ReadonlyArray<{ value: ReadAloudService; label: () => string }> = [
  { value: "elevenlabs", label: () => t("voice.elevenlabs.label") },
  { value: "fish", label: () => t("voice.fish.label") },
  { value: "xai", label: () => t("voice.grok.label") },
  { value: "gemini", label: () => "Gemini" },
  { value: "openai", label: () => "OpenAI" },
  { value: "deepgram", label: () => "Deepgram" },
  { value: "cartesia", label: () => "Cartesia" },
  { value: "chatterbox", label: () => t("voice.chatterboxLocal") },
];

const canTidy = (instance: InstanceInfo): boolean => instance.capabilities?.backgroundText !== false;

export type MicState = "granted" | "denied" | "prompt" | "default" | "unknown";

export function micStateFrom(raw: string | undefined): MicState {
  if (raw === "granted") return "granted";
  if (raw === "denied" || raw === "restricted") return "denied";
  if (raw === "not-determined" || raw === "prompt") return "prompt";
  if (raw === "unsupported") return "default";
  return "unknown";
}

function useVoiceDevice(): VoiceDevice {
  useDesktopCapabilities();
  useSyncExternalStore(onPhoneVoice, phoneVoice, () => null);
  return currentVoiceDevice();
}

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
    ? <Button size="row" onClick={() => void desktop.permRequestMic().catch(() => false).then(refresh)}>{t("settings.voice.mic.allow")}</Button>
    : state === "denied" && desktop ? <OpenSystemSettings pane="mic" />
      : state === "denied" && phoneSettings ? <Button size="row" onClick={() => void phoneSettings().catch(() => {})}>{t("settings.voice.mic.openSettings")}</Button>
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
      <Button size="row" data-voice-test="" busy={listening} busyLabel={t("settings.voice.testListening")} onClick={() => void run()}>{t("settings.voice.testStart")}</Button>
    </SettingRow>
  );
}

function CleanupRows({ prefs }: { prefs: VoicePrefs }) {
  const { state, dispatch } = useStore();
  const canOpenModels = modelsPageHere();
  const { on, instanceId, model } = prefs.cleanup;
  const isAnyAiReady = state.instances.some((instance) => instance.snapshot.state === "available" && canTidy(instance));
  return (
    <>
      <SwitchRow
        data-panel-row="voice-cleanup"
        title={t("settings.voice.cleanup")}
        hint={t("settings.voice.cleanupHint")}
        checked={on}
        onChange={() => void setVoicePrefs((current) => ({ cleanup: { ...current.cleanup, on: !current.cleanup.on } }))}
      />
      {on && (isAnyAiReady ? (
        <SettingRow title={t("settings.voice.cleanupModel")}>
          <ModelOrAutomatic
            picked={model ? { instanceId, model } : null}
            isOffered={canTidy}
            automaticHint={t("settings.voice.cleanupQuick")}
            label={t("settings.voice.cleanupModel")}
            onPick={(picked) => setVoicePrefs({ cleanup: { on: true, instanceId: picked?.instanceId ?? "", model: picked?.model ?? "" } })}
          />
        </SettingRow>
      ) : (
        <SettingRow title={t("settings.voice.cleanupModel")} subtitle={t(canOpenModels ? "settings.voice.cleanupNone" : "settings.voice.cleanupNoneElsewhere")}>
          {canOpenModels && <Button size="row" onClick={() => dispatch(openSettings("models"))}>{t("settings.voice.cleanupOpenModels")}</Button>}
        </SettingRow>
      ))}
    </>
  );
}

function ReadAloudRows() {
  const { state, dispatch } = useStore();
  const bots = state.bots;
  const service = state.config?.tts?.provider;
  const forAll = (patch: Partial<Pick<Bot, "speakReplies" | "voiceNotes">>) => {
    for (const bot of bots) dispatch({ type: "updateBot", botId: bot.id, patch });
  };
  const reads = bots.length > 0 && bots.every((bot) => bot.speakReplies);
  const notes = bots.every((bot) => bot.voiceNotes !== false);
  const services = READ_ALOUD_SERVICES.map((option) => ({ value: option.value as string, label: option.label() }));
  return (
    <>
      <SwitchRow data-panel-row="voice-read-replies" title={t("voice.readReplies")} hint={t("voice.settings.read.repliesHint")} checked={reads} disabled={!bots.length}
        onChange={() => forAll({ speakReplies: !reads })} />
      <SwitchRow data-panel-row="voice-notes" title={t("voice.notes")} hint={t("voice.settings.read.notesHint")} checked={notes} disabled={!bots.length}
        onChange={() => forAll({ voiceNotes: !notes })} />
      <SettingRow title={t("voice.settings.read.with")}>
        <Dropdown
          data-settings-select="voice-read-with"
          label={t("voice.settings.read.with")}
          value={service ?? ""}
          options={service && services.some((option) => option.value === service) ? services : [{ value: service ?? "", label: service === "system" ? t("voice.macBuiltIn") : t("voice.use.none"), disabled: true }, ...services]}
          onValueChange={(provider) => void putConfig({ tts: { provider } }).then((config) => dispatch({ type: "configStatus", config }))}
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
