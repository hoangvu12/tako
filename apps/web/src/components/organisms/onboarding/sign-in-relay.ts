import type { LoopbackRelay } from "./connect-stages";
import type { Loopback } from "./sign-in-links";

const never = () => new Promise<void>(() => {});

export class SignInRelay {
  private port: number | null = null;
  private readonly relay: LoopbackRelay | undefined;

  constructor(relay: LoopbackRelay | undefined) { this.relay = relay; }

  get available(): boolean { return this.relay !== undefined; }

  async open({ port, path }: Loopback): Promise<boolean> {
    if (this.port === port) return true;
    if (!this.relay) return false;
    this.close();
    const isOpen = await this.relay.open(port, path).catch(() => false);
    if (isOpen) this.port = port;
    return isOpen;
  }

  close(): void {
    if (this.port === null) return;
    void this.relay?.close(this.port).catch(() => {});
    this.port = null;
  }

  async passOn(signal: AbortSignal, complete: (callbackUrl: string) => Promise<string | null>): Promise<void> {
    const { port, relay } = this;
    if (port === null || !relay) return never();
    const callbackUrl = await relay.next(port);
    if (!callbackUrl || signal.aborted) return never();
    try {
      const location = await complete(callbackUrl);
      await relay.done(port, { ok: true, location }).catch(() => {});
    } catch (cause) {
      await relay.done(port, { ok: false }).catch(() => {});
      throw cause;
    } finally {
      if (this.port === port) this.port = null;
    }
  }
}
