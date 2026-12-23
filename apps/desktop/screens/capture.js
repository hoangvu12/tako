import { candidatesGathered, watchForOtherPath, keepUdpCandidatesFrom } from "./tailnet-path.mjs";

const { send, on } = window.screens;
const MAX_BITRATE = 8_000_000;
const MAX_FPS = 30;
const SILENT_MS = 4_500;
const CONTROL_SILENT_MS = 2_000;

const openScreen = (sourceId) => navigator.mediaDevices.getUserMedia({
  video: { mandatory: { chromeMediaSource: "desktop", chromeMediaSourceId: sourceId, maxWidth: 1920, maxHeight: 1080, maxFrameRate: MAX_FPS } },
});

const answers = (question, answer) => on(question, async (data) => {
  try {
    send("answered", { answer: await answer(data) });
  } catch (error) {
    send("answered", { error: String(error) });
  }
});

answers("still", async (sourceId) => {
  const stream = await openScreen(sourceId);
  const video = Object.assign(document.createElement("video"), { srcObject: stream, muted: true });
  await video.play();
  const canvas = Object.assign(document.createElement("canvas"), { width: 48, height: 27 });
  canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL();
});

answers("list-encoders", async () => {
  const pc = new RTCPeerConnection();
  pc.addTransceiver("video", { direction: "sendonly" });
  await pc.createOffer();
});

on("watch", async ({ sourceId, offer, path }) => {
  const pc = new RTCPeerConnection();
  let channel = null;
  let stream = null;
  let over = false;
  let control = null;
  let controlWanted = false;
  let controlled = false;
  let heardAt = Infinity;

  const tell = (message) => { if (channel?.readyState === "open") channel.send(JSON.stringify(message)); };
  const giveBack = () => {
    control?.postMessage({ stop: true });
    control = null;
    controlWanted = controlled = false;
    send("control", false);
  };
  const stopCapture = () => { for (const track of stream?.getTracks() ?? []) track.stop(); };
  const end = (reason) => {
    if (over) return;
    over = true;
    stopCapture();
    giveBack();
    tell({ ended: reason });
    send("ended", reason);
  };
  window.addEventListener("message", ({ ports: [port] }) => {
    if (!controlWanted) return port.postMessage({ stop: true });
    control = port;
    port.addEventListener("message", ({ data: news }) => {
      if (control !== port) return;
      if (news.control) controlled = news.control === "on";
      if (news.control === "off") {
        control = null;
        controlWanted = false;
      }
      tell(news);
    });
    port.start();
  });
  on("control-gone", () => {
    if (!controlWanted) return;
    control = null;
    controlWanted = controlled = false;
    tell({ control: "off", because: "failed" });
  });
  const heard = ({ data }) => {
    heardAt = performance.now();
    const message = JSON.parse(data);
    if (message.ping) tell({ pong: true });
    else if (message.stop) end("viewer");
    else if (message.control === true && !over) {
      controlWanted = true;
      send("control", true);
    }
    else if (message.control === false) giveBack();
    else if (message.input && controlled) control.postMessage(message.input);
  };

  on("tell", tell);
  on("finish", (reason) => {
    end(reason);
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
    else if (controlled && silentMs > CONTROL_SILENT_MS) {
      giveBack();
      tell({ control: "off" });
    }
  }, 250);

  try {
    stream = await openScreen(sourceId);
    if (over) return stopCapture();
    const [track] = stream.getVideoTracks();
    track.contentHint = "motion";
    track.addEventListener("ended", () => end("display"));
    const sender = pc.addTrack(track, stream);
    await pc.setRemoteDescription({ type: "offer", sdp: keepUdpCandidatesFrom(offer, path.viewer) });
    await pc.setLocalDescription();
    watchForOtherPath(pc, { own: path.watched, peer: path.viewer }, () => { end("path"); pc.close(); });
    const parameters = sender.getParameters();
    Object.assign(parameters.encodings[0], { maxBitrate: MAX_BITRATE, maxFramerate: MAX_FPS });
    parameters.degradationPreference = "maintain-resolution";
    await sender.setParameters(parameters);
    await candidatesGathered(pc);
    send("answer", keepUdpCandidatesFrom(pc.localDescription.sdp, path.watched));
    heardAt = performance.now();
  } catch (error) {
    stopCapture();
    send("failed", String(error));
  }
});
send("listening");
