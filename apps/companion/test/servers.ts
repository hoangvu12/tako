import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

export function testServers() {
  const servers: Server[] = [];
  return {
    listen: (server: Server): Promise<number> => {
      servers.push(server);
      return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port)));
    },
    close: async (): Promise<void> => {
      for (const server of servers.splice(0).reverse()) {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    },
  };
}
