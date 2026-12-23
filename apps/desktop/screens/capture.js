import { candidatesGathered, watchForOtherPath, keepUdpCandidatesFrom } from "./tailnet-path.mjs";

const { send, on } = window.screens;
const MAX_BITRATE = 8_000_000;
const MAX_FPS = 30;
const SILENT_MS = 4_500;
const CONTROL_SILENT_MS = 2_000;
const CONNECT_WITHIN_MS = 15_000;

const openScreen = (sourceId) => navigator.mediaDevices.getUserMedia({
  video: { mandatory: { chromeMediaSource: "desktop", chromeMediaSourceId: sourceId, maxWidth: 1920, maxHeight: 1080, maxFrameRate: MAX_FPS } },
});

on("still", async (sourceId) => {
  const stream = await openScreen(sourceId);
  const video = Object.assign(document.createElement("video"), { srcObject: stream, muted: true });
  await video.play();
  const canvas = Object.assign(document.createElement("canvas"), { width: 48, height: 27 });
  canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
  for (const track of stream.getTracks()) track.stop();
  send("still-done", canvas.toDataURL());
});

on("list-encoders", async () => {
  const pc = new RTCPeerConnection();
  pc.addTransceiver("video", { direction: "sendonly" });
  await pc.createOffer();
  pc.close();
  send("list-encoders-done");
});

on("watch", async ({ sourceId, offer, path }) => {
  const pc = new RTCPeerConnection();
  let channel = null;
  let control = null;
  let controlled = false;
  let heardAt = performance.now() + CONNECT_WITHIN_MS - SILENT_MS;

  const tell = (message) => { if (channel?.readyState === "open") channel.send(JSON.stringify(message)); };
  const giveBack = () => {
    control?.postMessage({ stop: true });
    control = null;
    controlled = false;
    tell({ control: "off" });
    send("control", false);
  };
  const end = (reason) => {
    if (control) giveBack();
    send("ended", reason);
  };
  window.addEventListener("message", ({ ports: [port] }) => {
    control = port;
    port.addEventListener("message", ({ data: news }) => {
      if (control !== port) return;
      if (news.control) controlled = news.control === "on";
      if (news.control === "off") control = null;
      tell(news);
    });
    port.start();
  });
  const heard = ({ data }) => {
    heardAt = performance.now();
    const message = JSON.parse(data);
    if (message.ping) tell({ pong: true });
    else if (message.stop) end("viewer");
    else if (message.control === true) send("control", true);
    else if (message.control === false) giveBack();
    else if (message.input && controlled) control.postMessage(message.input);
  };

  on("tell", tell);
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
    control?.postMessage({ alive: true });
    const silentMs = performance.now() - heardAt;
    if (silentMs > SILENT_MS) end("lost");
    else if (controlled && silentMs > CONTROL_SILENT_MS) giveBack();
  }, 250);

  try {
    const stream = await openScreen(sourceId);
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
