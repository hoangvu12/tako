import type { RefusedModel } from "../../../../../packages/shared/voice-services";
import { loudness } from "../call/player";
import { MicError, openMic, toPcm16, type MicCapture } from "../voice-input/mic-capture";

export type DictationTrouble = "nothing-set-up" | "english-only" | "mic-refused" | "mic-missing" | "no-key" | "refused" | "allowance" | "network" | "service" | "home-computer" | "language" | "recogniser";

/** The dictation socket's text frames to the page. Its binary frames from the page are the microphone: 16-bit mono PCM at 16 kHz. */
export type DictationFrame =
  | { type: "open" }
  /** The whole take so far: the part that will not change, then the part that still may. */
  | { type: "words"; settled: string; loose: string }
  | { type: "done"; text: string }
  | { type: "failed"; why: "nothing-set-up" | "english-only" | "no-key" | "refused" | "allowance" | "network" | "service"; refusedModel?: RefusedModel; missingLanguage?: string; cannotRunHere?: true };

/** The page's one text frame: no more sound comes, the last words are wanted. Closing the socket instead drops the take. */
export type DictationPageFrame = { type: "finish" };

export interface DictationReason {
  refusedModel?: RefusedModel;
  missingLanguage?: string;
  cannotRunHere?: true;
}

export interface TakeEvents {
  microphoneLive(): void;
  level(loudness: number): void;
  words(settled: string, loose: string): void;
  done(text: string): void;
  failed(why: DictationTrouble, reason?: DictationReason): void;
}

export interface DictationTake {
  finish(): void;
  cancel(): void;
}

export type OpenTake = (on: TakeEvents) => DictationTake;

const OPEN_MS = 10_000;
const FRAMES_KEPT_WHILE_OPENING = 320;

export const openSocketTake: OpenTake = (on) => {
  let over = false;
  let mic: MicCapture | null = null;
  let finishing = false;
  const waiting: ArrayBuffer[] = [];
  const socket = new WebSocket(`${location.origin.replace(/^http/, "ws")}/api/voice/dictation`);
  const close = () => {
    over = true;
    clearTimeout(timer);
    mic?.close();
    socket.onclose = null;
    socket.onmessage = null;
    socket.close();
  };
  const fail = (why: DictationTrouble, reason?: DictationReason) => {
    if (over) return;
    close();
    on.failed(why, reason);
  };
  const timer = setTimeout(() => fail("home-computer"), OPEN_MS);
  const say = (frame: DictationPageFrame) => socket.send(JSON.stringify(frame));
  socket.onopen = () => {
    clearTimeout(timer);
    for (const pcm of waiting.splice(0)) socket.send(pcm);
    if (finishing) say({ type: "finish" });
  };
  socket.onclose = () => fail("home-computer");
  socket.onmessage = ({ data }: MessageEvent<string>) => {
    if (over || typeof data !== "string") return;
    const frame = JSON.parse(data) as DictationFrame;
    if (frame.type === "words") on.words(frame.settled, frame.loose);
    else if (frame.type === "failed") fail(frame.why, frame);
    else if (frame.type === "done") {
      close();
      on.done(frame.text);
    }
  };
  // A page that is not on a secure address has no microphone to ask for.
  const asked = navigator.mediaDevices ? openMic((frame) => {
    if (over || finishing) return;
    on.level(loudness(frame));
    const pcm = toPcm16(frame).buffer as ArrayBuffer;
    if (socket.readyState === WebSocket.OPEN) socket.send(pcm);
    else if (waiting.push(pcm) > FRAMES_KEPT_WHILE_OPENING) waiting.shift();
  }) : Promise.reject(new MicError("microphone-blocked"));
  asked.then((opened) => {
    if (over) return opened.close();
    mic = opened;
    on.microphoneLive();
  }, (error: unknown) => fail(error instanceof MicError && error.reason === "microphone-missing" ? "mic-missing" : "mic-refused"));
  return {
    finish: () => {
      if (over || finishing) return;
      finishing = true;
      mic?.close();
      if (socket.readyState === WebSocket.OPEN) say({ type: "finish" });
    },
    cancel: () => { if (!over) close(); },
  };
};

let opener: OpenTake = openSocketTake;

export const openTake: OpenTake = (on) => opener(on);

export function replaceTakeOpener(open: OpenTake): () => void {
  opener = open;
  return () => { opener = openSocketTake; };
}
