import ts from "typescript";

import { eachNode, sourcesUnder, unique, type Source } from "./read-source.ts";

const OPENS = new Set(["WebSocket", "EventSource", "RTCPeerConnection", "WebTransport"]);

export function liveIn(sources: readonly Source[]): string[] {
  const ways: string[] = [];
  for (const source of sources) {
    eachNode(source, (node) => {
      if (ts.isNewExpression(node) && OPENS.has(node.expression.getText().replace(/^(?:window|globalThis|self)\./, ""))) {
        ways.push(`${node.expression.getText().replace(/^(?:window|globalThis|self)\./, "")} opened in ${source.file}`);
      }
      if (ts.isCallExpression(node) && /(?:^|\.)upgrades\.route$/.test(node.expression.getText())) ways.push(`WebSocket taken in ${source.file}`);
    });
  }
  return unique(ways);
}

export const liveWays = (): string[] => liveIn(["apps/web/src", "apps/mobile/src", "apps/desktop", "apps/server/routes", "apps/server/device-link", "apps/server/mobile"].flatMap(sourcesUnder));
