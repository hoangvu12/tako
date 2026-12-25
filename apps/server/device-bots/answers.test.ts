import { Readable } from "node:stream";
import { expect, it } from "vite-plus/test";

import type { RequestAuth } from "../request-auth.ts";
import { json } from "../harness/http.ts";
import { createAnswers } from "./answers.ts";

it("passes a use of the app on to the device that holds the open chat only when it is the owner's", async () => {
  const asked: string[] = [];
  const { presence } = createAnswers({
    threadElsewhere: () => "server",
    ask: async (device: string) => { asked.push(device); return { status: 200, type: "application/json", bytes: Buffer.from("{}") }; },
  } as unknown as Parameters<typeof createAnswers>[0]);
  const use = (auth: RequestAuth) => presence({
    req: Readable.from([Buffer.from(JSON.stringify({ threadId: "t1", timeZone: "Europe/London" }))]), auth, method: "POST", path: "/api/presence/active",
  } as never);
  await use({ kind: "loopback", scopes: ["client"], trust: "service" });
  expect(asked).toEqual([]);
  await use({ kind: "loopback", scopes: ["admin", "client"] });
  expect(asked).toEqual(["server"]);
});

it("lists the bot desktops of every device and sends a restart to the device that has the desktop", async () => {
  const desktop = (name: string) => ({ name, state: "running", vpsAlias: "box", ownerBotId: "b1", ownerName: "Nova", orphaned: false, inUse: false });
  const list = (name: string) => ({ configured: true, available: true, vpsAliases: ["box"], problem: null, instances: [desktop(name)] });
  const forwarded: string[] = [];
  const answers = createAnswers({
    self: () => ({ id: "desk", name: "desk" }), others: () => [{ id: "laptop", name: "laptop", online: true }],
    ask: async () => ({ status: 200, type: "application/json", bytes: Buffer.from(JSON.stringify(list("theirs"))) }),
    forward: async (device: string) => { forwarded.push(device); },
  } as unknown as Parameters<typeof createAnswers>[0]);
  let body = "";
  const res = { writeHead: () => {}, end: (data: string) => { body = data; } };
  const asked = (method: string, path: string) => ({ method, path, url: new URL(path, "http://localhost"), res }) as never;
  await answers["bot-desktops"](asked("GET", "/api/computers/vps"), new Map());
  json(res as never, 200, list("ours"));
  expect(JSON.parse(body)).toMatchObject({ instances: [{ name: "ours" }, { name: "theirs", device: { id: "laptop" } }], missingDevices: [] });

  await answers["bot-desktop"](asked("POST", "/api/computers/vps/ours/restart"));
  expect(forwarded).toEqual([]);
  await answers["bot-desktop"](asked("POST", "/api/computers/vps/theirs/restart"));
  expect(forwarded).toEqual(["laptop"]);
});
