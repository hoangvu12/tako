import { expect, it } from "vite-plus/test";

import { loadingLine } from "./app-loading";

const line = (connected: boolean, hydrated: boolean, { developer = false, unreachable = false } = {}) =>
  loadingLine({ connected, hydrated, developer, unreachable });

it("says No bots yet only once the bots have loaded and there are none, never while they load after the move", () => {
  expect(line(true, false), "connected, bots not loaded yet").toEqual({ text: "app.loading.waking", busy: true, command: false, failed: false });
  expect(line(false, false).text).toBe("app.loading.waking");
  expect(line(true, true)).toEqual({ text: "app.loading.noBots", busy: false, command: false, failed: false });
});

it("names the command that starts a server only in a developer's build, while nothing answers", () => {
  expect(line(false, false).command).toBe(false);
  expect(line(false, false, { developer: true }).command).toBe(true);
  expect(line(true, false, { developer: true }).command).toBe(false);
});

it("stops the endless loader once the server has not answered: says it can't be reached, with the command in a developer's build", () => {
  expect(line(false, false, { unreachable: true })).toEqual({ text: "app.loading.unreachable", busy: false, command: false, failed: true });
  expect(line(false, false, { unreachable: true, developer: true }).command).toBe(true);
  expect(line(true, true, { unreachable: true }).text, "loaded after all").toBe("app.loading.noBots");
});
