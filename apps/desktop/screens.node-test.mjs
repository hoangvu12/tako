import assert from "node:assert/strict";
import test from "node:test";

import { controlLine } from "./screens/control-lines.mjs";
import { keepUdpCandidatesFrom } from "./screens/tailnet-path.mjs";

test("the control helper is told only complete actions inside the picture", () => {
  assert.equal(controlLine({ move: [0.5, 1] }), "move 0.500000 1.000000");
  assert.equal(controlLine({ button: 2, down: true, at: [0, 0.25] }), "button 2 1 0.000000 0.250000");
  assert.equal(controlLine({ wheel: [0, -120] }), "wheel 0 -120");
  assert.equal(controlLine({ key: 162, down: false }), "key 162 0");
  assert.equal(controlLine({ text: "Tiếng Việt\n" }), `text ${Buffer.from("Tiếng Việt\n").toString("base64")}`);

  for (const wrong of [{ move: [0.5, 1.2] }, { move: [Number.NaN, 0] }, { button: 9, down: true, at: [0, 0] }, { wheel: [0, 1e9] }, { key: "65\ntext QQ==", down: true }, { text: "" }, {}, null]) {
    assert.equal(controlLine(wrong), null, JSON.stringify(wrong));
  }
});

test("a session description offers no address but the Tailscale one", () => {
  const sdp = [
    "m=video 9 UDP/TLS/RTP/SAVPF 96",
    "a=candidate:1 1 udp 2122260223 192.168.1.20 50000 typ host",
    "a=candidate:2 1 udp 2122194687 100.64.0.7 50001 typ host",
    "a=candidate:3 1 udp 2122129151 100.64.0.70 50002 typ host",
    "a=candidate:4 1 tcp 1518214911 100.64.0.7 9 typ host tcptype active",
    "a=candidate:5 1 udp 2122063615 fd7a:115c::7 50003 typ host",
    "a=mid:0",
  ].join("\r\n");
  assert.equal(keepUdpCandidatesFrom(sdp, "100.64.0.7"), [
    "m=video 9 UDP/TLS/RTP/SAVPF 96",
    "a=candidate:2 1 udp 2122194687 100.64.0.7 50001 typ host",
    "a=mid:0",
  ].join("\r\n"));
});
