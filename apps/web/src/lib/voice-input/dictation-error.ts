import { createElement, type ReactNode } from "react";
import { withOpenSettings } from "@/components/OpenSystemSettings";
import { withVoiceSettings } from "@/components/OpenVoiceSettings";
import { VOICE_PROVIDER_INFO } from "../../../../desktop/voice-catalog.mjs";
import { t } from "../i18n";
import type { VoiceEnd } from "./bridge";
import type { systemEngineWhere, ResolvedEngine } from "./engines";

function serviceName(engine: ResolvedEngine): string {
  return engine.kind === "provider" ? VOICE_PROVIDER_INFO[engine.provider].name : "";
}

/** The body of the "nothing here can listen" card; the composer gives it a title and the way to pick a service. */
function NoRecognizerNote() {
  return t("composer.voice.noRecognizer");
}

/** Nothing on this device can listen: say so plainly, with the way to pick a service. */
function noRecognizer(): ReactNode {
  return createElement(NoRecognizerNote);
}

/** The calm line shown over the composer when voice input could not go on. */
export function dictationError(info: VoiceEnd, engine: ResolvedEngine, where: ReturnType<typeof systemEngineWhere>): ReactNode {
  if (info.message) return info.message;
  const reason = info.reason ?? "";
  const service = serviceName(engine);
  if (reason === "unsupported-locale") return t("composer.dictation.language");
  if (info.code === 2) return engine.kind === "none" ? noRecognizer() : t("composer.dictation.unavailable");
  if (reason === "mic-denied") return withOpenSettings(t("composer.voice.micDenied"), "mic");
  if (reason === "speech-not-authorized") return withOpenSettings(t("composer.dictation.permission"), "speech");
  if (reason === "dictation-disabled") return t("composer.dictation.disabled");
  if (reason === "mic-failed" && where === "mac") return withOpenSettings(t("composer.dictation.micFailed"), "mic");
  if (reason === "mic-failed" || reason === "microphone-blocked") {
    if (where === "iphone" || where === "android") return t("composer.voice.micBlocked.phone");
    if (where === "browser") return t("composer.voice.micBlocked.browser");
    if (where === "windows") return t("composer.voice.micBlocked.windows");
    return where === "mac" ? withOpenSettings(t("composer.dictation.micFailed"), "mic") : t("composer.voice.micMissing");
  }
  if (reason === "microphone-missing") return t("composer.voice.micMissing");
  if (reason === "recognizer-unavailable") {
    return where === "windows" ? withVoiceSettings(t("composer.voice.windowsRecognizer"), "composer.voice.chooseService") : noRecognizer();
  }
  if (reason === "service-bad-key") return withVoiceSettings(t("composer.voice.serviceKey", { service }), "composer.voice.checkKey");
  if (reason === "service-rate-limited") return t("composer.voice.serviceBusy", { service });
  if (reason === "service-network") return t("composer.voice.serviceOffline", { service });
  if (reason === "service-not-set-up") return withVoiceSettings(t("composer.voice.serviceSetup", { service }), "composer.voice.finishSetup");
  if (reason === "transcribe-timeout") return t("composer.voice.timeout");
  if (reason.startsWith("service-") && service) return t("composer.voice.serviceFailed", { service });
  return t("composer.dictation.failed");
}
