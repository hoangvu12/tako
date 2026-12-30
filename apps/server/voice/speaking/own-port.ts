import { once } from "node:events";
import { connect, createServer, type AddressInfo } from "node:net";

import { interfaceTable } from "../../device-link/network-addresses.ts";

export const HOME = "127.0.0.1";
const ANSWERS_WITHIN_MS = 300;

export async function freePort(): Promise<number> {
  const server = createServer().listen(0, HOME);
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, "close");
  return port;
}

const answersAt = (host: string, port: number): Promise<boolean> => new Promise((resolve) => {
  const socket = connect({ host, port, timeout: ANSWERS_WITHIN_MS });
  const say = (answers: boolean) => () => { socket.destroy(); resolve(answers); };
  socket.once("connect", say(true)).once("timeout", say(false)).once("error", say(false));
});

/** Linux and Windows answer on all of 127.0.0.0/8, so 127.0.0.2 reaches a program that listens on every address, also without a network; macOS answers on 127.0.0.1 only. */
const otherAddresses = (): string[] => ["127.0.0.2", ...Object.values(interfaceTable()).flatMap((addresses = []) => addresses)
  .map((one) => one.family === "IPv6" && one.scopeid ? `${one.address}%${one.scopeid}` : one.address)
  .filter((address) => address !== HOME)];

export const isReachedFromOutside = async (port: number): Promise<boolean> => (await Promise.all(otherAddresses().map((host) => answersAt(host, port)))).some(Boolean);
