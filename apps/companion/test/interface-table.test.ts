// Windows can refuse the adapter list; Node then throws a SystemError with no syscall or code, and the companion must
// keep running instead of exiting 1 on the next mDNS query.
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

const os = vi.hoisted(() => ({ refuse: false }));
vi.mock("node:os", async (original) => {
  const real = await original<typeof import("node:os")>();
  return {
    ...real,
    networkInterfaces: () => {
      if (!os.refuse) return real.networkInterfaces();
      const error = new Error("A system error occurred: undefined returned undefined (undefined)") as Error & { code: string };
      error.name = "SystemError";
      error.code = "ERR_SYSTEM_ERROR";
      throw error;
    },
  };
});

const { interfaceTable, lanAddresses, lanInterfaces } = await import("../../server/device-link/network-addresses.ts");
const { isOnLink, MdnsResponder, TYPE } = await import("../src/mdns.ts");
const { askResponder, query } = await import("./mdns-query.ts");

afterEach(() => {
  os.refuse = false;
});

describe("a computer whose network adapters cannot be listed", () => {
  it("reads as having none, instead of throwing", () => {
    os.refuse = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(interfaceTable()).toEqual({});
    expect(lanAddresses()).toEqual([]);
    expect(lanInterfaces()).toEqual([]);
    expect(isOnLink("127.0.0.1")).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("keeps the mDNS responder alive through a query, and answers once the adapters list again", async () => {
    const responder = new MdnsResponder({ port: 0, multicast: false });
    const service = { name: "Test computer", type: "_tako._tcp", host: "tako-test.local", port: 8443, addresses: ["192.168.1.42"], txt: ["v=1"] };
    expect(await responder.advertise(service)).toBe(true);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      os.refuse = true;
      await expect(askResponder(responder.address()!, query("_tako._tcp.local", TYPE.PTR), 500)).rejects.toThrow("no response");
      os.refuse = false;
      await askResponder(responder.address()!, query("_tako._tcp.local", TYPE.PTR));
    } finally {
      warn.mockRestore();
      await responder.stop();
    }
  });
});
