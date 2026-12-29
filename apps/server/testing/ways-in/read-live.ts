import ts from "typescript";

import { maySay } from "../../../../scripts/testing/may-say.ts";
import { eachNode, sourcesUnder, unique, type Source } from "./read-source.ts";
import { kindsIn } from "./read-types.ts";

const OPENS = new Set(["WebSocket", "EventSource", "RTCPeerConnection", "WebTransport"]);

export function liveIn(sources: readonly Source[]): string[] {
  const ways: string[] = [];
  for (const source of sources) {
    if (![...OPENS].some((name) => source.text.includes(name))) continue;
    eachNode(source, (node) => {
      if (ts.isNewExpression(node) && OPENS.has(node.expression.getText().replace(/^(?:window|globalThis|self)\./, ""))) {
        ways.push(`${node.expression.getText().replace(/^(?:window|globalThis|self)\./, "")} opened in ${source.file}`);
      }
    });
  }
  return unique(ways);
}

export function takenIn(sources: readonly Source[]): string[] {
  const ways: string[] = [];
  for (const source of sources) {
    if (!maySay(source.text, (text) => text.includes("upgrade"))) continue;
    eachNode(source, (node) => {
      if (!ts.isCallExpression(node)) return;
      const [event] = node.arguments;
      const upgrade = /\.(?:on|once|addListener)$/.test(node.expression.getText()) && event && ts.isStringLiteralLike(event) && event.text === "upgrade";
      if (upgrade || /(?:^|\.)upgrades\.route$/.test(node.expression.getText())) ways.push(`WebSocket taken in ${source.file}`);
    });
  }
  return unique(ways);
}

export const liveWays = (): string[] => {
  const apps = ["apps/web/src", "apps/mobile/src", "apps/desktop"].flatMap(sourcesUnder);
  const server = sourcesUnder("apps/server");
  const browser = kindsIn("apps/web/src/lib/browser-stream-client.ts", "PreviewStreamInput", "type").map((kind) => `browser stream ${kind}`);
  return unique([...liveIn(apps), ...takenIn([...apps, ...server]), ...browser]);
};
