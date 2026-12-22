import type { Tailnet } from "./tailnet.ts";

export type Standing = "owner" | "someone-else" | "unknown";

export function createOwnerGate(deps: { userOf(address: string): Promise<number | null> }) {
  const open = new Set<{ address: string; stillAllowed(address: string): boolean | Promise<boolean>; end(): void }>();
  const approvedSinceRead = new Set<string>();
  let tailnet: Tailnet | null = null;

  function listed(address: string): Standing {
    if (!tailnet) return "unknown";
    if (address === tailnet.self.address) return "owner";
    const node = tailnet.peers.find((peer) => peer.address === address);
    if (!node) return "unknown";
    return node.userId === tailnet.self.userId ? "owner" : "someone-else";
  }

  async function mayCall(address: string): Promise<boolean> {
    const standing = listed(address);
    if (standing !== "unknown") return standing === "owner";
    if (approvedSinceRead.has(address)) return true;
    const asked = tailnet;
    if (!asked) return false;
    const user = await deps.userOf(address);
    if (user !== tailnet?.self.userId) return false;
    if (asked === tailnet) approvedSinceRead.add(address);
    return true;
  }

  const mayBeCalled = (address: string) => listed(address) === "owner";

  const whileAllowed = (stillAllowed: (address: string) => boolean | Promise<boolean>) => (address: string, end: () => void): (() => void) => {
    const exchange = { address, stillAllowed, end };
    open.add(exchange);
    return () => { open.delete(exchange); };
  };

  return {
    listed,
    mayCall,
    incoming: whileAllowed(mayCall),
    outgoing: whileAllowed(mayBeCalled),
    async read(next: Tailnet | null): Promise<void> {
      tailnet = next;
      approvedSinceRead.clear();
      await Promise.all([...open].map(async ({ address, stillAllowed, end }) => { if (!await stillAllowed(address)) end(); }));
    },
  };
}
