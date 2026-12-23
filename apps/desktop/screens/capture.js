import { candidatesGathered, watchForOtherPath, keepUdpCandidatesFrom } from "./tailnet-path.mjs";

const { send, on } = window.screens;
const MAX_BITRATE = 8_000_000;
const MAX_FPS = 30;
const SILENT_MS = 4_500;
const CONTROL_SILENT_MS = 2_000;
const CONNECT_WITHIN_MS = 15_000;

on("list-encoders", async () => {
  const pc = new RTCPeerConnection();
  pc.addTransceiver("video", { direction: "sendonly" });
  await pc.createOffer();
  pc.close();
  send("encoders-listed");
});

on("watch", async ({ sourceId, offer, path }) => {
  const pc = new RTCPeerConnection();
  let channel = null;
  let controlled = false;
  let heardAt = performance.now() + CONNECT_WITHIN_MS - SILENT_MS;

  const tell = (message) => { if (channel?.readyState === "open") channel.send(JSON.stringify(message)); };
  const end = (reason) => send("ended", reason);
  const heard = ({ data }) => {
    heardAt = performance.now();
    const message = JSON.parse(data);
    if (message.ping) tell({ pong: true });
    else if (message.stop) end("viewer");
    else send("viewer-message", message);
  };

  on("tell", (message) => {
    if (message.control) controlled = message.control === "on";
    tell(message);
  });
  on("finish", async (reason) => {
    for (const { track } of pc.getSenders()) track?.stop();
    tell({ ended: reason });
    setTimeout(() => send("finished"), 100);
  });
  pc.addEventListener("datachannel", (event) => {
    channel = event.channel;
    channel.addEventListener("message", heard);
    channel.addEventListener("close", () => end("viewer"));
  });
  pc.addEventListener("connectionstatechange", () => {
    if (pc.connectionState === "connected") heardAt = performance.now();
    if (pc.connectionState === "failed") end("lost");
  });
  setInterval(() => {
    const silentMs = performance.now() - heardAt;
    if (silentMs > SILENT_MS) end("lost");
    else if (controlled && silentMs > CONTROL_SILENT_MS) send("viewer-message", { control: false });
  }, 250);

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { mandatory: { chromeMediaSource: "desktop", chromeMediaSourceId: sourceId, maxWidth: 1920, maxHeight: 1080, maxFrameRate: MAX_FPS } },
    });
    const [track] = stream.getVideoTracks();
    track.contentHint = "motion";
    track.addEventListener("ended", () => end("display"));
    const sender = pc.addTrack(track, stream);
    await pc.setRemoteDescription({ type: "offer", sdp: keepUdpCandidatesFrom(offer, path.viewer) });
    await pc.setLocalDescription();
    watchForOtherPath(pc, { own: path.watched, peer: path.viewer }, () => { pc.close(); end("path"); });
    const parameters = sender.getParameters();
    Object.assign(parameters.encodings[0], { maxBitrate: MAX_BITRATE, maxFramerate: MAX_FPS });
    parameters.degradationPreference = "maintain-resolution";
    await sender.setParameters(parameters);
    await candidatesGathered(pc);
    send("answer", keepUdpCandidatesFrom(pc.localDescription.sdp, path.watched));
  } catch (error) {
    send("failed", String(error));
  }
});
send("listening");
