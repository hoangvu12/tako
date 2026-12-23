import { expect, it } from "vite-plus/test";

import { createBotDirectory } from "./bot-directory.ts";

it("still names the bots of a device that just went off, when the device that is Home now has no rows of it yet", async () => {
  const device = (id: string, self: boolean) => ({ id, name: id, online: self, alwaysOn: false, self });
  const directory = createBotDirectory({
    link: {
      id: "laptop", name: "laptop", devices: () => [device("laptop", true), device("studio", false)], handle: () => {},
      call: async (_device, route) => route.output.parse({ version: 1, devices: [], bots: [], threads: [], order: [], sections: [] }) as never,
    },
    home: () => "laptop",
    bots: () => [],
    lastKnown: () => [{ id: "cedar", name: "Cedar", owner: "studio", device: "studio", online: false, color: "teal" }],
    runsCommands: () => true, skills: () => [], mcpServers: () => [], approvalMode: () => "ask", automations: () => 0, engines: async () => [],
  });

  expect((await directory.members()).members).toMatchObject([{ id: "cedar", name: "Cedar", device: "studio" }]);
  const resolve = await directory.resolver({ id: "ada", name: "Ada" }, () => null);
  expect(resolve("Cedar")).toMatchObject({ id: "cedar" });
});
