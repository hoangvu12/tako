import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";
import { devDataDir, devPort, devUserDataDir } from "./dev-defaults.mjs";

test("electron folder sits beside the installed app's", () => {
  // expected paths through join: windows writes them with backslashes
  assert.equal(devUserDataDir("/Users/p/Library/Application Support/duskbot"), join("/Users/p/Library/Application Support/duskbot-dev"));
  assert.equal(devUserDataDir("/Users/p/Library/Application Support/duskbot-dev"), "/Users/p/Library/Application Support/duskbot-dev");
});

test("data folder: an explicit one wins, else ~/.duskbot-dev, never ~/.duskbot", () => {
  assert.equal(devDataDir({}, "/Users/p"), join("/Users/p/.duskbot-dev"));
  assert.equal(devDataDir({ DUSK_DATA_DIR: "" }, "/Users/p"), join("/Users/p/.duskbot-dev"));
  assert.equal(devDataDir({ DUSK_DATA_DIR: "/t/d" }, "/Users/p"), "/t/d");
});

test("port: DUSK_PORT wins, 8799 while free, else the first free pair from 8819", async () => {
  const busy = (...ports) => async (port) => ports.includes(port);
  assert.equal(await devPort({ DUSK_PORT: "9001" }, busy(8799, 9001)), 9001);
  assert.equal(await devPort({}, busy()), 8799);
  assert.equal(await devPort({}, busy(8799)), 8819);
  assert.equal(await devPort({ DUSK_PORT: "" }, busy(8799, 8819)), 8820);
  assert.equal(await devPort({}, busy(8799, 8820)), 8821, "the webhook port beside it must be free too");
});
