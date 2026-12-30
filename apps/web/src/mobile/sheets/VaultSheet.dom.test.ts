// @vitest-environment happy-dom
import { createElement } from "react";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";

import { publishLiveFrame, publishMissedFrames } from "@/lib/live-events";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { close, contactNamed, hold, leaveVault, loginNamed, openVault, reads, row, secretNamed, show, vault, writes } from "@/components/organisms/keys/vault-screen";
import { control, onScreen, press, says, settled, until } from "@/components/organisms/skills/testing/skills-screen";
import { VaultSheet } from "./VaultSheet";

const ALL = ["/api/logins", "/api/saved-secrets", "/api/vault/contacts"];
const Page = () => createElement(VaultSheet, { sheet: { kind: "vault" }, open: true, onClose() {}, onOpenSheet() {}, onOpenChat() {} });
const isWhole = () => Boolean(row("example.org") && row("Shop key") && control(/^Asha Rao/));

beforeEach(() => {
  forgetAnswers();
  openVault();
  Object.assign(vault, { logins: [loginNamed("l1", "example.org")], secrets: [secretNamed("s1", "Shop key")], contacts: [contactNamed("c1", "Asha Rao")] });
});
afterEach(leaveVault);

it("opened again it shows logins, secrets and contacts at once and asks nothing", async () => {
  show(Page);
  await until(isWhole);
  await settled();
  close();
  show(Page);
  expect(isWhole()).toBe(true);
  await settled();
  expect(reads()).toEqual(ALL);
});

it("a login added while it was closed comes at the next opening, with the old list on screen meanwhile", async () => {
  show(Page);
  await until(isWhole);
  close();
  vault.logins = [...vault.logins, loginNamed("l2", "example.net")];
  publishLiveFrame({ kind: "list.changed", list: "logins" });
  await settled();
  expect(reads()).toEqual(ALL);
  const release = hold();
  show(Page);
  expect([isWhole(), Boolean(row("example.net"))]).toEqual([true, false]);
  release();
  await until(() => row("example.net"));
  expect(reads()).toEqual(["/api/logins", ...ALL]);
});

it("a refresh that fails keeps everything and says so, and trying again clears that", async () => {
  show(Page);
  await until(isWhole);
  vault.refused = Object.fromEntries(ALL.map((address) => [`GET ${address}`, "Down."]));
  publishMissedFrames();
  await until(() => control("Couldn't refresh. Try again"));
  expect(isWhole()).toBe(true);
  vault.refused = {};
  await press("Couldn't refresh. Try again");
  await until(() => !control("Couldn't refresh. Try again"));
  expect(isWhole()).toBe(true);
});

it("tells a vault that did not open from an empty one, and opens it on Try again", async () => {
  vault.refused["GET /api/saved-secrets"] = "Down.";
  show(Page);
  await says("Couldn't open your vault");
  expect(onScreen()).not.toContain("Your vault is empty");
  vault.refused = {};
  await press("Try again");
  await until(isWhole);
});

it("deletes a login on the second tap, and says why when that is refused", async () => {
  show(Page);
  await until(isWhole);
  vault.refused["DELETE /api/logins/l1"] = "Not now.";
  await press(/^example.org/);
  await press("Delete");
  expect(writes()).toEqual([]);
  await press("Tap again to delete");
  await says("Not now.");
  vault.refused = {};
  await press("Delete");
  await press("Tap again to delete");
  await until(() => !row("example.org") && row("Shop key"));
});

it("an open login changes with a change made elsewhere, and closes when it is deleted there", async () => {
  show(Page);
  await until(isWhole);
  await press(/^example.org/);
  await until(() => control("Delete"));
  vault.logins = [loginNamed("l1", "example.org", { username: "new-team" })];
  publishLiveFrame({ kind: "list.changed", list: "logins" });
  await until(() => [...document.querySelectorAll("*")].some((one) => one.textContent === "new-team"));
  vault.logins = [];
  publishLiveFrame({ kind: "list.changed", list: "logins" });
  await until(() => !control("Delete") && row("Shop key"));
});

it("puts the line under the contacts only once they are in, so it is not pushed down", async () => {
  const release = hold("/api/vault/contacts");
  show(Page);
  await until(() => row("example.org"));
  expect(onScreen()).toContain("Contacts");
  expect(onScreen()).not.toContain("Bots ask for one detail");
  release();
  await until(isWhole);
  expect(onScreen()).toContain("Bots ask for one detail");
});
