export type CallMark = { at: number } & (
  | { what: "microphone-open" }
  /** The microphone's own sound, as the page sends it. */
  | { what: "person"; loud: boolean }
  | { what: "frame"; type: string; turn?: string; who?: string; final?: boolean; speaking?: boolean; trouble?: string }
  | { what: "heard"; turn: string; ms: number }
  /** A stretch of the voice leaving the speaker, reported once it has been quiet for a while. */
  | { what: "voice"; until: number }
);

/** Runs in the page before any of its scripts, so it is sent as source and can use nothing outside itself. */
function tap(): void {
  const marks: CallMark[] = [];
  const now = () => performance.timeOrigin + performance.now();
  (window as unknown as { callMarks: CallMark[] }).callMarks = marks;

  const getUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (constraints) => {
    const stream = await getUserMedia(constraints);
    marks.push({ at: now(), what: "microphone-open" });
    return stream;
  };

  const LOUD = 0.02, QUIET_FRAMES = 16;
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
      this.addEventListener("message", ({ data }) => {
        if (typeof data !== "string") return;
        const { type, turn, who, final, speaking, trouble } = JSON.parse(data);
        marks.push({ at: now(), what: "frame", type, turn, who, final, speaking, trouble });
      });
    }
    send(data: string | ArrayBuffer) {
      super.send(data);
      if (typeof data !== "string") return hearMicrophone(new Int16Array(data));
      const { type, turn, ms } = JSON.parse(data);
      if (type === "heard") marks.push({ at: now(), what: "heard", turn, ms });
    }
  };

  const METER = `registerProcessor("meter", class extends AudioWorkletProcessor {
    from = -1; until = 0;
    process([[sound]]) {
      if (sound?.some((sample) => Math.abs(sample) > 0.001)) {
        if (this.from < 0) this.from = currentTime;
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
    meter.port.onmessage = ({ data: { from, until } }: MessageEvent<{ from: number; until: number }>) => {
      const { contextTime, performanceTime } = context.getOutputTimestamp();
      const wall = (time: number) => performance.timeOrigin + performanceTime! + (time - contextTime!) * 1000;
      marks.push({ at: wall(from), what: "voice", until: wall(until) });
    };
    connect.call(source, meter);
  };
  AudioNode.prototype.connect = function (this: AudioNode, to: AudioNode | AudioParam, ...rest: number[]) {
    if (to instanceof AudioDestinationNode) void measure(this, to.context as AudioContext);
    return connect.call(this, to, ...rest);
  } as typeof AudioNode.prototype.connect;
}

export const callTap = `(${tap.toString()})();`;
