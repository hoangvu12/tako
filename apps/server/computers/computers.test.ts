import { subscribe, unsubscribe } from "node:diagnostics_channel";
import type { IncomingMessage } from "node:http";

import { afterAll, beforeAll, expect, it, vi } from "vite-plus/test";

import { homeVault } from "../home/vault.ts";
import { SavedSecretStore } from "../saved-secrets.ts";
import { devicesWithHome, SHOWS, type Synced } from "../testing/devices-with-home.ts";
import { startComputers } from "./computers.ts";

type Computers = ReturnType<typeof startComputers>;
type Device = Synced<{ docs: Computers["doc"][]; computers: Computers; vault: ReturnType<typeof homeVault>; toldPages: boolean[] }>;

let devices: Device[] = [];
let close: () => Promise<void>;

beforeAll(async () => {
  ({ devices, close } = await devicesWithHome(["server", "laptop"], ({ dataDir, link }) => {
    const vault = homeVault();
    const toldPages: boolean[] = [];
    const computers = startComputers({
      dataDir, home: vault, homeSync: () => devices.find(({ device }) => device.link === link)?.home,
      homeStore: new SavedSecretStore({ dataDir, key: { get: () => "a5".repeat(32), peek: () => "a5".repeat(32) } }),
      store: { bots: [], bot: () => undefined, tasks: () => [], patchBot: () => null, patchTask: () => null, appendMessage: () => null } as never,
      devices: { list: link.devices, use: async () => { throw new Error("no computer use here"); }, selfHasDesktop: () => false },
      movedAway: () => false, language: () => undefined, botChanged: () => {}, hasComputersChanged: () => toldPages.push(!toldPages.at(-1)),
    });
    return { docs: [computers.doc], computers, vault, toldPages };
  }));
  for (const { vault, device, home } of devices) vault.serve(device.link, home.state);
}, 60_000);

afterAll(() => close?.());

async function addOn({ computers }: Device, name: string): Promise<string> {
  let answer: { status: number; body: any } | undefined;
  const secret = `-----BEGIN OPENSSH PRIVATE KEY-----\n${"a".repeat(64)}\n-----END OPENSSH PRIVATE KEY-----`;
  await computers.routes({ req: {}, res: {}, path: "/api/computers", method: "POST", json: (_: unknown, status: number, body: unknown) => { answer = { status, body }; }, readBody: async () => ({ name, address: "box.example.test", secret }) } as never);
  expect(answer).toMatchObject({ status: 201 });
  return answer!.body.computer.id;
}

async function requestsTo({ device }: Device, pulls: number): Promise<string[]> {
  const received: string[] = [];
  const note = (message: unknown) => {
    const { request } = message as { request: IncomingMessage };
    if (request.socket.localAddress === device.address.host) received.push(request.url!);
  };
  subscribe("http.server.request.start", note);
  try {
    await vi.waitFor(() => expect(received.filter((url) => url === "/link/home-pull").length).toBeGreaterThanOrEqual(pulls), SHOWS);
  } finally { unsubscribe("http.server.request.start", note); }
  return received;
}

it("shows Home's computers on another device, and again after an outage in which nothing changed", async () => {
  const [server, laptop] = devices as [Device, Device];
  const first = await addOn(server, "Studio box");
  await vi.waitFor(() => expect(laptop.computers.computerName(first)).toBe("Studio box"), SHOWS);
  const second = await addOn(server, "Attic box");
  await vi.waitFor(() => expect(laptop.computers.computerName(second)).toBe("Attic box"), SHOWS);

  laptop.device.away(true);
  await vi.waitFor(() => expect(laptop.computers.computerName(first)).toBeUndefined(), SHOWS);
  laptop.device.away(false);
  await vi.waitFor(() => expect(laptop.computers.computerName(first)).toBe("Studio box"), SHOWS);
  expect(laptop.toldPages, "an outage is not a list without computers").toEqual([true]);
}, 90_000);

it("sends Home no sealed calls while its computers stay the same", async () => {
  const [server, laptop] = devices as [Device, Device];
  const id = await addOn(server, "Quiet box");
  await vi.waitFor(() => expect(laptop.computers.computerName(id)).toBe("Quiet box"), SHOWS);
  await requestsTo(server, 3);
  expect(await requestsTo(server, 3)).not.toContain("/link/home-vault");
}, 60_000);
