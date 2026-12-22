/** The session description with only the UDP candidates on `address`. */
export function onlyFrom(sdp, address) {
  return sdp.split("\r\n").filter((line) => {
    if (!line.startsWith("a=candidate:")) return true;
    const [, , protocol, , from] = line.split(" ");
    return protocol.toLowerCase() === "udp" && from === address;
  }).join("\r\n");
}

/** Calls `onOther` as soon as the connection runs between any two addresses but these. */
export function keepToPath(pc, { own, peer }, onOther) {
  const ice = pc.sctp.transport.iceTransport;
  const check = () => {
    const pair = ice.getSelectedCandidatePair();
    if (pair && (pair.local.address !== own || pair.remote.address !== peer)) onOther();
  };
  ice.addEventListener("selectedcandidatepairchange", check);
  check();
}

export const candidatesGathered = (pc) => new Promise((resolve) => {
  const check = () => { if (pc.iceGatheringState === "complete") resolve(); };
  pc.addEventListener("icegatheringstatechange", check);
  check();
});
