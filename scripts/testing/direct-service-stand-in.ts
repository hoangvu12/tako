export interface DirectStandIn {
  asked: Array<{ path: string; offer: boolean }>;
  told: string[];
  pagesOnCall(): number;
  heard(): Promise<{ packets: number; loudnessSum: number }>;
  say(who: "person" | "bot", words: string): void;
  speak(on: boolean): void;
  hangUp(): void;
}

function selfContainedPageScript(): void {
  const serverFetch = window.fetch.bind(window);
  const asked: DirectStandIn["asked"] = [];
  const told: string[] = [];
  const call = { callId: "direct-stand-in", service: "openai", client: "web", startedAt: Date.now(), status: "live" };
  let far: RTCPeerConnection;
  let channel: RTCDataChannel;
  let loudness: GainNode;
  let loudnessSum = 0;
  const tell = (event: object) => channel.send(JSON.stringify(event));

  async function answer(offer: string): Promise<string> {
    far = new RTCPeerConnection();
    const audio = new AudioContext();
    const tone = audio.createOscillator(), out = audio.createMediaStreamDestination();
    loudness = audio.createGain();
    loudness.gain.value = 0;
    tone.connect(loudness).connect(out);
    tone.start();
    far.addTrack(out.stream.getAudioTracks()[0]!, out.stream);
    far.ontrack = ({ track }) => {
      const ear = new Audio();
      const stream = new MediaStream([track]);
      ear.srcObject = stream;
      ear.muted = true;
      void ear.play();
      const meter = audio.createAnalyser(), samples = new Float32Array(meter.fftSize);
      audio.createMediaStreamSource(stream).connect(meter);
      setInterval(() => {
        meter.getFloatTimeDomainData(samples);
        loudnessSum += Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
      }, 100);
    };
    far.ondatachannel = (event) => {
      channel = event.channel;
      channel.onmessage = ({ data }) => told.push(JSON.parse(data).type);
      channel.onopen = () => tell({ type: "session.started" });
    };
    await far.setRemoteDescription({ type: "offer", sdp: offer });
    await far.setLocalDescription();
    while (far.iceGatheringState !== "complete") await new Promise((next) => setTimeout(next, 20));
    return far.localDescription!.sdp;
  }

  const onCall = new Set<object>();
  class CallSocket {
    onopen?: () => void;
    constructor() { onCall.add(this); setTimeout(() => this.onopen?.()); }
    close() { onCall.delete(this); }
  }
  window.WebSocket = new Proxy(window.WebSocket, {
    construct: (ServerSocket, [url, ...rest]) => new URL(url, location.href).pathname === `/api/voice/call/${call.callId}/sound` ? new CallSocket() : new ServerSocket(url, ...rest),
  });

  window.fetch = async (input, init) => {
    const { pathname } = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (!pathname.startsWith("/api/voice/call")) return serverFetch(input, init);
    const { offer, ...target } = init?.body ? JSON.parse(String(init.body)) : {};
    asked.push({ path: pathname, offer: Boolean(offer) });
    if (pathname !== "/api/voice/call/start") return Response.json({ call: null });
    return Response.json(offer ? { call: { ...call, ...target }, sound: { kind: "direct", answer: await answer(offer) } } : { next: "offer" });
  };
  const service: DirectStandIn = {
    asked, told,
    pagesOnCall: () => onCall.size,
    heard: async () => {
      const stats = [...(await far.getStats()).values()].find(({ type }) => type === "inbound-rtp");
      return { packets: stats.packetsReceived, loudnessSum };
    },
    say: (who, words) => tell({ type: `session.${who === "person" ? "input" : "output"}_transcript.delta`, delta: words }),
    speak: (on) => { loudness.gain.value = on ? 0.3 : 0; },
    hangUp: () => tell({ type: "session.closed" }),
  };
  Object.assign(window, { directService: service });
}

export const directServiceStandIn = `(${selfContainedPageScript.toString()})();`;
