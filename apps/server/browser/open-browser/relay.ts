import { createServer, type Server } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { WebSocketServer, type WebSocket } from "ws";
import { z } from "zod";

import { botOf, endKey, newSecret, relayProof, savedAddress, saveAddress, type OpenBrowser } from "./address.ts";
import { BotConnection, botCommand, type BotCommand, type BrowserAnswer, type BrowserEvent } from "./bot-connection.ts";
import { NativeMessages } from "./native-messages.ts";

const LARGEST_COMMAND_BYTES = 64 << 20;
const PORT_TRIES = 10;
const PORT_RETRY_MS = 200;

const hello = z.object({ browser: z.string(), instance: z.string(), userAgent: z.string(), build: z.string() });

const folder = process.env.BROWSER_RELAY_DIR;
if (!folder) throw new Error("BROWSER_RELAY_DIR names the folder for the relay's address");

const connections = new Map<number, { bot: string; ws: WebSocket; connection: BotConnection }>();
let address: OpenBrowser | null = null;

function commandIn(data: string): BotCommand | null {
  try { return botCommand.parse(JSON.parse(data)); }
  catch { return null; }
}

const listenOn = (server: Server, port: number) => new Promise<boolean>((resolve, reject) => {
  const failed = (error: NodeJS.ErrnoException) => (error.code === "EADDRINUSE" || error.code === "EACCES" ? resolve(false) : reject(error));
  server.once("error", failed);
  server.listen(port, "127.0.0.1", () => {
    server.off("error", failed);
    resolve(true);
  });
});

async function listen(server: Server, saved: OpenBrowser | null): Promise<Pick<OpenBrowser, "port" | "secret">> {
  for (let tries = 0; saved && tries < PORT_TRIES; tries++) {
    if (await listenOn(server, saved.port)) return saved;
    await sleep(PORT_RETRY_MS);
  }
  await listenOn(server, 0);
  return { port: (server.address() as { port: number }).port, secret: newSecret() };
}

async function serve({ browser, instance, userAgent }: z.output<typeof hello>): Promise<void> {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: LARGEST_COMMAND_BYTES });
  const server = createServer((request, response) => {
    const asked = request.headers.origin === undefined ? address : null;
    if (asked && request.method === "GET") return void response.end(relayProof(asked.secret, request.url!.slice(1)));
    const ends = asked !== null && request.method === "DELETE" && request.headers.authorization === endKey(asked.secret);
    response.writeHead(ends ? 204 : 404).end(() => { if (ends) leave(); });
  });
  let lastConnection = 0;
  server.on("upgrade", (request, socket, head) => {
    const bot = address && request.headers.host === `127.0.0.1:${address.port}` ? botOf(request.url ?? "", address.secret) : null;
    // Security: a browser always names the page's origin, so a web page never gets through, not even with the right key.
    if (!bot || request.headers.origin !== undefined) return void socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    sockets.handleUpgrade(request, socket, head, (ws) => {
      const id = ++lastConnection;
      const connection = new BotConnection({
        bot, userAgent, toBot: (message) => ws.send(JSON.stringify(message)), toBrowser: (command) => extension.sendCommand(id, command), end: () => ws.close(),
        endAll: () => { for (const other of connections.values()) if (other.bot === bot.id) other.ws.terminate(); },
      });
      connections.set(id, { bot: bot.id, ws, connection });
      ws.on("message", (data) => {
        const command = commandIn(String(data));
        if (command) void connection.fromBot(command);
        else ws.terminate();
      });
      ws.on("error", () => ws.terminate());
      ws.on("close", () => {
        connections.delete(id);
        extension.send({ c: id, close: true });
      });
    });
  });
  const which = { browser, instance };
  address = { ...which, ...await listen(server, savedAddress(folder!, which)), pid: process.pid };
  saveAddress(folder!, address);
}

const shipped = process.env.BROWSER_EXTENSION_BUILD;

function greet(extensionSays: z.output<typeof hello>): void {
  if (extensionSays.build !== shipped) extension.send({ reload: true });
  else void serve(extensionSays);
}

const extension = new NativeMessages(process.stdin, process.stdout, (message) => {
  if (message.hello) greet(hello.parse(message.hello));
  else if (message.ping) extension.send({ pong: message.ping });
  else for (const id of message.to as number[]) connections.get(id)?.connection.fromBrowser(message.m as BrowserAnswer | BrowserEvent);
});

function leave(): void {
  if (address && savedAddress(folder!, address)?.pid === process.pid) saveAddress(folder!, { ...address, pid: null });
  process.exit(0);
}

process.stdin.on("end", leave);
