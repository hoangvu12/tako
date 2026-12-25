import type { Server } from "node:http";
import { Window } from "happy-dom";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { createControlServer } from "../src/control.ts";
import { DeviceRegistry } from "../src/devices.ts";

const TOKEN = "c".repeat(43);
let control: Server;
let origin = "";

beforeAll(async () => {
  control = createControlServer({
    devices: new DeviceRegistry(),
    controlToken: () => TOKEN,
    companionPort: 8810,
    secretPublicKey: () => "",
    hostedUrl: () => null,
    setHostedUrl: () => {},
    discovery: () => ({ advertising: false, name: "Test computer" }),
    connectedDeviceIds: () => [],
    disconnectDevice: () => {},
    revoked: () => {},
    refreshTailscale: async () => {},
  });
  origin = await new Promise<string>((resolve) =>
    control.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(control.address() as { port: number }).port}`)),
  );
});

afterAll(async () => {
  await new Promise<void>((resolve) => control.close(() => resolve()));
});

it("shows the pairing page once the companion answers, when it did not at first or for a moment later", async () => {
  const html = await (await fetch(origin)).text();
  const script = /<script type="module">([\s\S]*)<\/script>/.exec(html)![1]!;
  const window = new Window({ url: `${origin}/#token=${TOKEN}` });
  window.document.write(html.replace(script, ""));
  let answers = false;
  let refresh = async () => {};
  const page = new (Object.getPrototypeOf(async () => {}).constructor)("document", "location", "history", "fetch", "setTimeout", script);
  await page(window.document, window.location, window.history,
    (path: string, init: RequestInit) => answers ? fetch(origin + path, init) : Promise.reject(new TypeError("Failed to fetch")),
    (next: () => Promise<void>) => { refresh = next; });
  const text = () => window.document.body.textContent;

  answers = true;
  await expect.poll(async () => { await refresh(); return text(); }).toContain("No phones are paired yet.");

  answers = false;
  await refresh();
  await fetch(`${origin}/pairing`, { method: "POST", headers: { "x-tako-control-token": TOKEN } });
  answers = true;
  await refresh();
  expect(text()).toContain("Enter it on your phone.");
  await window.happyDOM.close();
});
