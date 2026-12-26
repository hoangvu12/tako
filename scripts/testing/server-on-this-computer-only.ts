import { appendFileSync } from "node:fs";
import net from "node:net";
import { join } from "node:path";

const THIS_COMPUTER = new Set(["127.0.0.1", "localhost", "::1"]);

function hostOf([first, second]: readonly unknown[]): string {
  const options = Array.isArray(first) ? first[0] : first;
  if (options && typeof options === "object") return "path" in options ? "localhost" : "host" in options && typeof options.host === "string" ? options.host : "localhost";
  return typeof second === "string" ? second : "localhost";
}

function refuseSocketsOfThisProcessThatLeaveThisComputer(triedLog: string): void {
  const connect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function (this: net.Socket, ...args: unknown[]) {
    const host = hostOf(args);
    if (THIS_COMPUTER.has(host)) return Reflect.apply(connect, this, args);
    appendFileSync(triedLog, `${host}\n`);
    queueMicrotask(() => this.destroy(new Error(`This server reaches nothing but this computer, and ${host} is elsewhere.`)));
    return this;
  } as typeof connect;
}

refuseSocketsOfThisProcessThatLeaveThisComputer(join(process.env.TAKO_DATA_DIR!, "outside-addresses-tried.log"));
await import("../../apps/server/index.ts");
