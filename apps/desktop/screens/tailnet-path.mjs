export function keepUdpCandidatesFrom(sdp, address) {
  return sdp.split("\r\n").filter((line) => {
    if (!line.startsWith("a=candidate:")) return true;
    const [, , protocol, , from] = line.split(" ");
    return protocol.toLowerCase() === "udp" && from === address;
  }).map((line) => (line.startsWith("c=IN ") ? "c=IN IP4 0.0.0.0" : line)).join("\r\n");
}

export function watchForOtherPath(pc, { own, peer = null }, onLeftPath) {
  const ice = pc.sctp.transport.iceTransport;
  const check = () => {
    const pair = ice.getSelectedCandidatePair();
    if (pair && (pair.local.address !== own || (peer && pair.remote.address !== peer))) onLeftPath();
  };
  ice.addEventListener("selectedcandidatepairchange", check);
  check();
}

export const candidatesGathered = (pc) => new Promise((resolve) => {
  const check = () => { if (pc.iceGatheringState === "complete") resolve(); };
  pc.addEventListener("icegatheringstatechange", check);
  check();
});
