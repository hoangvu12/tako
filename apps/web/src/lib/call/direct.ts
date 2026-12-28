import { api } from "@/state/api";
import { crestOf, levelDb, Vad } from "../voice-call/vad";
import { FRAME_MS } from "../voice-call/capture";
import { openCallSocket, keepCallSocketOpen } from "./call-socket";
import { callChat, watchCallChat } from "./chat";
import { CallFailed, type CallHost, type OpenSound } from "./link";
import { openMutedMicrophone } from "./microphone";
import { loudness } from "./player";

const GATHER_MS = 10_000;
const CONNECT_MS = 20_000;
const END_REASON_MS = 3_000;
const AUDIBLE = 0.02;
const VOICE_PAUSE_MS = 500;
const LATE_WORDS_MS = 2_500;

type Speaker = "person" | "bot";

export class DirectTalk {
  private readonly vad = new Vad();
  private readonly turns: Partial<Record<Speaker, { id: string; text: string; wordsAt: number }>> = {};
  private latest: Speaker | null = null;
  private count = 0;
  private voiceAt = Number.NEGATIVE_INFINITY;
  private readonly host: Pick<CallHost, "phase" | "words">;

  constructor(host: Pick<CallHost, "phase" | "words">) {
    this.host = host;
  }

  frame(frame: Float32Array, voiceLevel: number, now: number): void {
    if (voiceLevel > AUDIBLE) this.voiceAt = now;
    this.vad.feed(levelDb(frame), FRAME_MS, this.voiceSounds(now), crestOf(frame));
    this.show(now);
  }

  words(who: Speaker, delta: string, now: number): void {
    if (who === "bot") this.voiceAt = now;
    let turn = this.turns[who];
    if (!turn || (this.latest !== who && now - turn.wordsAt > LATE_WORDS_MS)) {
      if (this.latest) this.settle(this.latest);
      this.count += 1;
      turn = { id: `${who}-${this.count}`, text: "", wordsAt: now };
      this.turns[who] = turn;
      this.latest = who;
    }
    turn.text += delta;
    turn.wordsAt = now;
    this.host.words({ id: turn.id, who, text: turn.text.trim(), final: this.latest !== who });
    this.show(now);
  }

  private voiceSounds(now: number): boolean {
    return now - this.voiceAt < VOICE_PAUSE_MS;
  }

  private show(now: number): void {
    this.host.phase(this.vad.speaking ? "person" : this.voiceSounds(now) ? "bot" : "quiet");
  }

  private settle(who: Speaker): void {
    const { id, text } = this.turns[who]!;
    this.host.words({ id, who, text: text.trim(), final: true });
  }
}

function gathered(peer: RTCPeerConnection): Promise<void> {
  if (peer.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, GATHER_MS);
    peer.addEventListener("icegatheringstatechange", () => {
      if (peer.iceGatheringState !== "complete") return;
      clearTimeout(timer);
      resolve();
    });
  });
}

function connected(peer: RTCPeerConnection): Promise<void> {
  return new Promise((resolve, reject) => {
    const settle = () => {
      if (peer.connectionState === "connected") resolve();
      else if (peer.connectionState === "failed") reject(new CallFailed("network", { serviceLineLost: true }));
      else return;
      clearTimeout(timer);
      peer.removeEventListener("connectionstatechange", settle);
    };
    const timer = setTimeout(() => reject(new CallFailed("network", { serviceLineLost: true })), CONNECT_MS);
    peer.addEventListener("connectionstatechange", settle);
    settle();
  });
}

function openEar(peer: RTCPeerConnection) {
  const element = new Audio();
  const context = new AudioContext();
  const analyser = context.createAnalyser();
  analyser.fftSize = 512;
  const scope = new Float32Array(analyser.fftSize);
  void context.resume().catch(() => {});
  peer.addEventListener("track", ({ track }) => {
    const voice = new MediaStream([track]);
    // Chromium gives a remote stream's sound to Web Audio only while an element plays that stream (crbug.com/933677).
    element.srcObject = voice;
    void element.play().catch(() => {});
    context.createMediaStreamSource(voice).connect(analyser);
  });
  return {
    level: () => {
      analyser.getFloatTimeDomainData(scope);
      return loudness(scope);
    },
    close: () => {
      element.srcObject = null;
      void context.close().catch(() => {});
    },
  };
}

const endOnServer = (callId: string) => api("/api/voice/call/end", { method: "POST", body: JSON.stringify({ callId }) }).catch(() => undefined);

export const openDirectSound: OpenSound = async (host, started) => {
  // A new connection cannot join the service's earlier session.
  if ("call" in started) await endOnServer(started.call.callId);
  const talk = new DirectTalk(host);
  const peer = new RTCPeerConnection();
  const ear = openEar(peer);
  let person = 0;
  let callId: string | null = null;
  let onCall: ReturnType<typeof keepCallSocketOpen> | undefined;
  let endTimer: ReturnType<typeof setTimeout> | undefined;
  let connectedOnce = false;
  const mic = await openMutedMicrophone(host, (frame) => {
    person = loudness(frame);
    talk.frame(frame, ear.level(), performance.now());
  }).catch((error: unknown) => {
    ear.close();
    peer.close();
    throw error;
  });
  for (const track of mic.stream.getAudioTracks()) peer.addTrack(track, mic.stream);
  const events = peer.createDataChannel("oai-events");
  const stopWatching = watchCallChat(() => {
    const call = callChat()?.state().liveCall;
    if (!callId || call?.callId !== callId) return;
    if (call.status === "ended") host.ended(call.trouble, { refusedModel: call.refusedModel, device: call.device });
    else if (connectedOnce && call.paused) host.ended("network");
  });
  events.onmessage = ({ data }: MessageEvent<string>) => {
    const event = JSON.parse(data) as { type: string; delta?: string };
    if (event.type === "session.input_transcript.delta") talk.words("person", event.delta ?? "", performance.now());
    else if (event.type === "session.output_transcript.delta") talk.words("bot", event.delta ?? "", performance.now());
    else if (event.type === "session.closed") endTimer ??= setTimeout(() => host.ended(), END_REASON_MS);
  };
  const close = (pausing = false) => {
    clearTimeout(endTimer);
    onCall?.leave(pausing ? { type: "pause" } : undefined);
    stopWatching();
    events.onmessage = null;
    if (!pausing && events.readyState === "open") events.send(JSON.stringify({ type: "session.close" }));
    mic.close();
    ear.close();
    peer.close();
    if (callId && !pausing) void endOnServer(callId);
  };
  try {
    await peer.setLocalDescription();
    await gathered(peer);
    const answer = await host.start(peer.localDescription!.sdp);
    if (!("sound" in answer) || answer.sound.kind !== "direct") throw new CallFailed("app-failed");
    const joinedCall = callId = answer.call.callId;
    await peer.setRemoteDescription({ type: "answer", sdp: answer.sound.answer }).catch(() => { throw new CallFailed("service"); });
    await connected(peer);
    connectedOnce = true;
    onCall = keepCallSocketOpen(() => openCallSocket(joinedCall));
  } catch (error) {
    close(error instanceof CallFailed && error.trouble === "network");
    throw error;
  }
  peer.addEventListener("connectionstatechange", () => { if (peer.connectionState === "failed") host.ended("network"); });
  return { levels: () => ({ person, bot: ear.level() }), mute: (on) => mic.setMuted(on), close };
};
