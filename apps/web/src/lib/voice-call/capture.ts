import { MicError, micFailureReason } from "../voice-input/mic-capture";

const CAPTURE_RATE = 16_000;
export const FRAME_SAMPLES = 512;
export const FRAME_MS = (FRAME_SAMPLES / CAPTURE_RATE) * 1000;

export interface CallMic {
  readonly stream: MediaStream;
  setMuted(muted: boolean): void;
  close(): void;
}

/** Chromium's echo canceller hears everything the app plays (Chrome-wide echo cancellation, on by default on macOS,
 * Windows and Linux), so the bot's voice is taken out of the microphone and the person can talk over it. Plain `true`:
 * `echoCancellation: "all"` delivered only silence in headless Chromium 151. */
const CONSTRAINTS: MediaStreamConstraints = {
  audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
};

async function lossReason(): Promise<MicError["reason"]> {
  const permission = await navigator.permissions?.query({ name: "microphone" }).catch(() => null);
  return !permission || permission.state === "granted" ? "microphone-missing" : "microphone-blocked";
}

export async function openCallMic(onFrame: (frame: Float32Array) => void, onLost: (reason: MicError["reason"]) => void): Promise<CallMic> {
  let stream: MediaStream | undefined;
  try {
    stream = await navigator.mediaDevices.getUserMedia(CONSTRAINTS);
    const context = new AudioContext({ sampleRate: CAPTURE_RATE });
    const source = context.createMediaStreamSource(stream);
    // ScriptProcessor rather than an AudioWorklet: no extra module to load, and 32 ms frames are plenty for turn-taking.
    const processor = context.createScriptProcessor(FRAME_SAMPLES, 1, 1);
    let open = true;
    let muted = false;
    processor.onaudioprocess = (event) => {
      if (!open) return;
      const frame = new Float32Array(event.inputBuffer.getChannelData(0));
      onFrame(muted ? frame.fill(0) : frame);
    };
    source.connect(processor);
    processor.connect(context.destination);
    void context.resume().catch(() => {});
    const tracks = stream.getTracks();
    for (const track of tracks) track.onended = () => void lossReason().then((reason) => { if (open) onLost(reason); });
    return {
      stream,
      setMuted(next) {
        muted = next;
        for (const track of tracks) track.enabled = !next;
      },
      close() {
        if (!open) return;
        open = false;
        processor.onaudioprocess = null;
        source.disconnect();
        processor.disconnect();
        for (const track of tracks) track.stop();
        void context.close().catch(() => {});
      },
    };
  } catch (error) {
    stream?.getTracks().forEach((track) => track.stop());
    throw error instanceof MicError ? error : new MicError(micFailureReason(error));
  }
}
