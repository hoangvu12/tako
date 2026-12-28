import { CALL_ALIVE_MS, type CallFrame, type CallPageFrame } from "../../../../../packages/shared/voice-call";
import { openCallSocket } from "./call-socket";
import { CallFailed, type OpenSound } from "./link";
import { openMutedMicrophone } from "./microphone";
import { loudness, VoicePlayer } from "./player";

function pcm16(samples: Float32Array): ArrayBuffer {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) out[i] = Math.max(-1, Math.min(1, samples[i]!)) * 0x7fff;
  return out.buffer;
}

export const openRelaySound: OpenSound = async (host, started) => {
  if (!("sound" in started) || started.sound.kind !== "relay") throw new CallFailed("app-failed");
  let person = 0;
  let speaking = false;
  let socket: WebSocket | null = null;
  const mic = await openMutedMicrophone(host, (frame) => {
    person = loudness(frame);
    if (socket?.readyState === WebSocket.OPEN) socket.send(pcm16(frame));
  });
  try { socket = await openCallSocket(started.call.callId); }
  catch (error) {
    mic.close();
    throw error;
  }
  const line = socket;
  const tellHeard = (turn: string | null, ms: number) => {
    if (turn) line.send(JSON.stringify({ type: "heard", turn, ms } satisfies CallPageFrame));
  };
  const player = new VoicePlayer(started.sound.outputRate, (turn, ms) => {
    tellHeard(turn, ms);
    if (player.silent) host.phase(speaking ? "person" : "quiet");
  });
  let lostAfterSilence: ReturnType<typeof setTimeout> | undefined;
  const hear = (frame: CallFrame) => {
    switch (frame.type) {
      case "open": return;
      case "alive":
        clearTimeout(lostAfterSilence);
        lostAfterSilence = setTimeout(() => host.ended("network"), 3 * CALL_ALIVE_MS);
        return;
      case "person":
        speaking = frame.speaking;
        return host.phase(speaking ? "person" : "quiet");
      case "words": return host.words({ id: frame.id, who: frame.who, text: frame.text, final: frame.final });
      case "voice":
        player.beginTurn(frame.turn);
        return host.phase("bot");
      case "voice-end": return player.end();
      case "stop":
        for (const { turn, ms } of player.stop()) tellHeard(turn, ms);
        return;
      case "ended": return host.ended(frame.trouble, { serviceLineLost: frame.trouble === "network", refusedModel: frame.refusedModel, failedService: frame.failedService, failedThinker: frame.failedThinker, need: frame.need, device: frame.device });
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
    close: (pausing) => {
      clearTimeout(lostAfterSilence);
      line.onclose = null;
      line.onmessage = null;
      mic.close();
      player.close();
      if (pausing && line.readyState === WebSocket.OPEN) line.send(JSON.stringify({ type: "pause" } satisfies CallPageFrame));
      line.close();
    },
  };
};
