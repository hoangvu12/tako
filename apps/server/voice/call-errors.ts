import type { CallTrouble } from "../../../packages/shared/voice-call.ts";
import type { RefusedModel } from "../../../packages/shared/voice-services.ts";
import type { LiveCallState, LiveEndReason } from "../../../packages/shared/wire.ts";
import type { VoiceServiceId } from "./contract.ts";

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

export class CallTroubleError extends Error {
  readonly trouble: CallTrouble;
  readonly service: VoiceServiceId | undefined;
  readonly language: string | undefined;
  readonly refusedModel: RefusedModel | undefined;
  readonly quit: true | undefined;
  constructor(trouble: CallTrouble, service?: VoiceServiceId, { language, refusedModel, quit }: { language?: string; refusedModel?: RefusedModel; quit?: true } = {}) {
    super(language ? `No call can be held in ${language}.` : refusedModel ? `The service refused the model ${refusedModel.id}.` : `The call could not start: ${trouble}.`);
    this.trouble = trouble;
    this.service = service;
    this.language = language;
    this.refusedModel = refusedModel;
    this.quit = quit;
  }
}

export function endedWhileOpening(endReason: LiveEndReason | undefined): Error {
  if (endReason === "signed-out") return new CallSignedOutError();
  return new CallTroubleError("ended", undefined, endReason === "shutdown" ? { quit: true } : {});
}
