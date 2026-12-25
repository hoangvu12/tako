import type { CallFrame, CallPageFrame } from "../../../../../packages/shared/voice-call";
import { MicError } from "../voice-input/mic-capture";
import { openCallMic, type CallMic } from "../voice-call/capture";
import { CallFailed, type OpenSound } from "./link";
import { loudness, VoicePlayer } from "./player";

const OPEN_MS = 10_000;

function pcm16(samples: Float32Array): ArrayBuffer {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) out[i] = Math.max(-1, Math.min(1, samples[i]!)) * 0x7fff;
  return out.buffer;
}

function openSocket(callId: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`${location.origin.replace(/^http/, "ws")}/api/voice/call/${callId}/sound`);
    socket.binaryType = "arraybuffer";
    const refuse = () => {
      clearTimeout(timer);
      socket.close();
      reject(new CallFailed("network"));
    };
    const timer = setTimeout(refuse, OPEN_MS);
    socket.onclose = refuse;
    socket.onopen = () => {
      clearTimeout(timer);
      resolve(socket);
    };
  });
}

async function openMic(onFrame: (frame: Float32Array) => void): Promise<CallMic> {
  // A page that is not on a secure address has no microphone to ask for.
  if (!navigator.mediaDevices) throw new CallFailed("mic-refused");
  try { return await openCallMic(onFrame); }
  catch (error) {
    throw new CallFailed(error instanceof MicError && error.reason === "microphone-missing" ? "mic-missing" : "mic-refused");
  }
}

export const openRelaySound: OpenSound = async (host, started, muted) => {
  if (!("sound" in started) || started.sound.kind !== "relay") throw new CallFailed("service");
  let person = 0;
  let speaking = false;
  let socket: WebSocket | null = null;
  const mic = await openMic((frame) => {
    person = loudness(frame);
    if (socket?.readyState === WebSocket.OPEN) socket.send(pcm16(frame));
  });
  mic.setMuted(muted);
  try { socket = await openSocket(started.call.callId); }
  catch (error) {
    mic.close();
    throw error;
  }
  const line = socket;
  let playing: string | null = null;
  const tellHeard = (ms: number) => {
    if (playing) line.send(JSON.stringify({ type: "heard", turn: playing, ms } satisfies CallPageFrame));
    playing = null;
  };
  const player = new VoicePlayer(started.sound.outputRate, (ms) => {
    tellHeard(ms);
    host.phase(speaking ? "person" : "quiet");
  });
  const hear = (frame: CallFrame) => {
    switch (frame.type) {
      case "open": return;
      case "person":
        speaking = frame.speaking;
        return host.phase(speaking ? "person" : "quiet");
      case "words": return host.words({ id: frame.id, who: frame.who, text: frame.text, final: frame.final });
      case "voice":
        playing = frame.turn;
        player.beginTurn();
        return host.phase("bot");
      case "voice-end": return player.end();
      case "stop":
        if (frame.turn === playing) tellHeard(player.stop());
        return;
      case "ended": return host.ended(frame.trouble);
    }
  };
  line.onmessage = ({ data }: MessageEvent<string | ArrayBuffer>) => {
    if (typeof data === "string") hear(JSON.parse(data) as CallFrame);
    else player.add(data);
  };
  line.onclose = () => host.ended("network");
  return {
    levels: () => ({ person, bot: player.level() }),
    mute: (on) => mic.setMuted(on),
    close: () => {
      line.onclose = null;
      line.onmessage = null;
      mic.close();
      player.close();
      line.close();
    },
  };
};
