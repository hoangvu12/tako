import type { CallPageFrame } from "../../../../../packages/shared/voice-call";
import { CallFailed } from "./link";

const OPEN_MS = 10_000;
const REJOIN_MS = 2_000;

export function openCallSocket(callId: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`${location.origin.replace(/^http/, "ws")}/api/voice/call/${callId}/sound`);
    socket.binaryType = "arraybuffer";
    const refuse = () => {
      clearTimeout(timer);
      socket.close();
      reject(new CallFailed("network"));
    };
    const timer = setTimeout(refuse, OPEN_MS);
    socket.onclose = refuse;
    socket.onopen = () => {
      clearTimeout(timer);
      resolve(socket);
    };
  });
}

export function keepCallSocketOpen(open: () => Promise<WebSocket>): { leave(last?: CallPageFrame): void } {
  let socket: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let left = false;
  const rejoin = () => { if (!left) timer = setTimeout(join, REJOIN_MS); };
  const join = () => void open().then((joined) => {
    if (left) return joined.close();
    socket = joined;
    joined.onclose = rejoin;
  }, rejoin);
  join();
  return {
    leave: (last) => {
      left = true;
      clearTimeout(timer);
      if (last && socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(last));
      socket?.close();
    },
  };
}
