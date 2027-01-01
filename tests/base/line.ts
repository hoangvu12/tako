import { once } from "node:events";
import { connect, createServer, type Server, type Socket } from "node:net";
import { withinTimeLeft } from "./time-left.ts";

export class Line {
  readonly #doors: Server[] = [];
  readonly #ends = new Set<Socket>();
  readonly #waiting: (() => void)[] = [];
  #isCut = false;
  #isStopped = false;
  #stopsAfterBytes = Infinity;
  #stops = Promise.withResolvers<void>();

  async leads(from: string, to: string, port: number, callerIsSeenAs: (address: string) => string): Promise<void> {
    const door = createServer({ allowHalfOpen: true }, (caller) => {
      if (this.#isCut) return void caller.destroy();
      const called = connect({ host: to, port, localAddress: callerIsSeenAs(caller.remoteAddress!), allowHalfOpen: true });
      this.#carries(caller, called);
      this.#carries(called, caller);
    }).listen(port, from);
    this.#doors.push(door);
    await once(door, "listening");
  }

  isCut(): void {
    this.#isCut = true;
    for (const end of this.#ends) end.destroy();
    this.goesOn();
  }

  isMended(): void {
    this.#isCut = false;
  }

  stopsAfter(bytes: number): void {
    this.#stopsAfterBytes = bytes;
    this.#stops = Promise.withResolvers();
  }

  async isInTheMiddle(): Promise<void> {
    await withinTimeLeft("the line between the computers is in the middle of something big", this.#stops.promise);
  }

  goesOn(): void {
    this.#stopsAfterBytes = Infinity;
    this.#isStopped = false;
    for (const passes of this.#waiting.splice(0)) passes();
  }

  closes(): void {
    for (const end of this.#ends) end.destroy();
    for (const door of this.#doors) door.close();
  }

  #carries(from: Socket, to: Socket): void {
    this.#ends.add(from);
    from.on("error", () => {});
    from.on("data", (piece: Buffer) => {
      this.#passes(() => { to.write(piece); });
      this.#stopsAfterBytes -= piece.length;
      if (this.#stopsAfterBytes > 0) return;
      this.#isStopped = true;
      this.#stops.resolve();
    });
    from.on("end", () => this.#passes(() => { to.end(); }));
    from.on("close", () => {
      this.#ends.delete(from);
      if (!from.readableEnded) to.destroy();
    });
  }

  #passes(act: () => void): void {
    if (this.#isStopped) this.#waiting.push(act);
    else act();
  }
}
