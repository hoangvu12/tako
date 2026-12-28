import type { CallTrouble } from "../../../packages/shared/voice-call.ts";
import type { KeyedService, PresetNeed, SpeakingId } from "../../../packages/shared/voice-presets.ts";
import type { RefusedModel } from "../../../packages/shared/voice-services.ts";
import type { LiveCallState, LiveEndReason } from "../../../packages/shared/wire.ts";

export class CallBusyError extends Error {
  readonly call: LiveCallState;
  constructor(call: LiveCallState) {
    super("A call is already running.");
    this.call = call;
  }
}

export class CallSignedOutError extends Error {
  constructor() {
    super("The sign-in that started this call has ended.");
  }
}

interface TroubleDetails { language?: string; refusedModel?: RefusedModel; failedService?: KeyedService; failedThinker?: LiveCallState["failedThinker"]; need?: PresetNeed; device?: string; quit?: true }

export class CallTroubleError extends Error {
  readonly trouble: CallTrouble;
  readonly service: SpeakingId | undefined;
  readonly details: TroubleDetails;
  constructor(trouble: CallTrouble, service?: SpeakingId, details: TroubleDetails = {}) {
    const { language, refusedModel } = details;
    super(language ? `No call can be held in ${language}.` : refusedModel ? `The service refused the model ${refusedModel.id}.` : `The call could not start: ${trouble}.`);
    this.trouble = trouble;
    this.service = service;
    this.details = details;
  }
}

export function endedWhileOpening(endReason: LiveEndReason | undefined): Error {
  if (endReason === "signed-out") return new CallSignedOutError();
  return new CallTroubleError("ended", undefined, endReason === "shutdown" ? { quit: true } : {});
}
