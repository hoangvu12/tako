import type { CallStartRefusal } from "../../packages/shared/voice-call.ts";
import type { RefusedModel } from "../../packages/shared/voice-services.ts";

export type CallMark = { at: number } & (
  | { what: "microphone-open" }
  | { what: "not-started"; refusal: CallStartRefusal }
  | { what: "person"; loud: boolean }
  | { what: "frame"; type: string; turn?: string; who?: string; text?: string; final?: boolean; speaking?: boolean; trouble?: string; refusedModel?: RefusedModel }
  | { what: "heard"; turn: string; ms: number }
  | { what: "voice"; until: number }
);

export interface TurnSound { samples: number; audibleSamples: Array<{ from: number; until: number }> }
export type VoiceSound = Record<string, TurnSound>;

/** Runs in the page before any of its scripts, so it is sent as source and can use nothing outside itself. */
function tap(): void {
  const marks: CallMark[] = [];
  const now = () => performance.timeOrigin + performance.now();
  const voiceSound: VoiceSound = {};
  let line = new Float32Array(), lineSaid = 0;
  const sayIntoMicrophone = async (wav: string) => {
    const { buffer } = Uint8Array.from(atob(wav), (letter) => letter.charCodeAt(0));
    line = (await new OfflineAudioContext(1, 1, 16_000).decodeAudioData(buffer)).getChannelData(0);
    lineSaid = 0;
  };
  Object.assign(window, { callMarks: marks, voiceSound, sayIntoMicrophone });

  const getUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (constraints) => {
    const stream = await getUserMedia(constraints);
    marks.push({ at: now(), what: "microphone-open" });
    return stream;
  };

  const fetchAsBefore = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const response = await fetchAsBefore(input, init);
    if (response.url.endsWith("/api/voice/call/start") && !response.ok) marks.push({ at: now(), what: "not-started", refusal: await response.clone().json() });
    return response;
  };

  const LOUD = 0.02, QUIET_FRAMES = 16, AUDIBLE = 0.001, BLOCK = 240;
  let loud = false, quietFrames = 0;
  const hearMicrophone = (pcm: Int16Array) => {
    const level = Math.sqrt(pcm.reduce((sum, sample) => sum + (sample / 32_768) ** 2, 0) / pcm.length);
    quietFrames = level > LOUD ? 0 : quietFrames + 1;
    if (loud ? quietFrames < QUIET_FRAMES : level <= LOUD) return;
    loud = !loud;
    marks.push({ at: now(), what: "person", loud });
  };
  window.WebSocket = class extends WebSocket {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols);
      if (!String(url).endsWith("/sound")) return;
      let voice: TurnSound;
      const receiveVoice = (pcm: Int16Array) => {
        for (let at = 0; at < pcm.length; at += BLOCK) {
          const block = pcm.subarray(at, at + BLOCK);
          if (block.some((sample) => Math.abs(sample) > AUDIBLE * 32_768)) voice.audibleSamples.push({ from: voice.samples + at, until: voice.samples + at + block.length });
        }
        voice.samples += pcm.length;
      };
      this.addEventListener("message", ({ data }) => {
        if (typeof data !== "string") return receiveVoice(new Int16Array(data));
        const { type, turn, who, text, final, speaking, trouble, refusedModel } = JSON.parse(data);
        if (type === "voice") voice = voiceSound[turn] = { samples: 0, audibleSamples: [] };
        marks.push({ at: now(), what: "frame", type, turn, who, text, final, speaking, trouble, refusedModel });
      });
    }
    send(data: string | ArrayBuffer) {
      if (typeof data !== "string") {
        const pcm = new Int16Array(data);
        for (let at = 0; at < pcm.length && lineSaid < line.length; at += 1, lineSaid += 1) pcm[at] = Math.max(-1, Math.min(1, pcm[at]! / 32_768 + line[lineSaid]!)) * 32_767;
        super.send(data);
        return hearMicrophone(pcm);
      }
      super.send(data);
      const { type, turn, ms } = JSON.parse(data);
      if (type === "heard") marks.push({ at: now(), what: "heard", turn, ms });
    }
  };

  const METER = `registerProcessor("meter", class extends AudioWorkletProcessor {
    from = -1; until = 0;
    process([[sound]]) {
      if (sound?.some((sample) => Math.abs(sample) > 0.001)) {
        if (this.from < 0) {
          this.from = currentTime;
          this.port.postMessage({ from: this.from, until: this.from });
        }
        this.until = currentTime + sound.length / sampleRate;
      } else if (this.from >= 0 && currentTime - this.until > 0.3) {
        this.port.postMessage({ from: this.from, until: this.until });
        this.from = -1;
      }
      return true;
    }
  })`;
  const meterUrl = URL.createObjectURL(new Blob([METER], { type: "text/javascript" }));
  const connect = AudioNode.prototype.connect as (this: AudioNode, to: AudioNode | AudioParam, ...rest: number[]) => AudioNode;
  const measure = async (source: AudioNode, context: AudioContext) => {
    await context.audioWorklet.addModule(meterUrl);
    const meter = new AudioWorkletNode(context, "meter", { numberOfOutputs: 0 });
    let heard: Extract<CallMark, { what: "voice" }> | undefined;
    meter.port.onmessage = ({ data: { from, until } }: MessageEvent<{ from: number; until: number }>) => {
      const { contextTime, performanceTime } = context.getOutputTimestamp();
      const wall = (time: number) => performance.timeOrigin + performanceTime! + (time - contextTime!) * 1000;
      if (from === until) marks.push(heard = { at: wall(from), what: "voice", until: wall(until) });
      else Object.assign(heard!, { at: wall(from), until: wall(until) });
    };
    connect.call(source, meter);
  };
  AudioNode.prototype.connect = function (this: AudioNode, to: AudioNode | AudioParam, ...rest: number[]) {
    if (to instanceof AudioDestinationNode) void measure(this, to.context as AudioContext);
    return connect.call(this, to, ...rest);
  } as typeof AudioNode.prototype.connect;
}

export const callTap = `(${tap.toString()})();`;
