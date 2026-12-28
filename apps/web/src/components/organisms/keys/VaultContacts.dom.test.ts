// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it } from "vite-plus/test";

import { forgetAnswers } from "@/state/server-data/kept-answers";
import { onScreen, says } from "@/components/organisms/skills/testing/skills-screen";
import { contactNamed, hold, leaveVault, openVault, show, vault } from "./vault-screen";
import { VaultContacts } from "./VaultContacts";

beforeEach(() => { forgetAnswers(); openVault(); });
afterEach(leaveVault);

it("lists each contact with how much is saved, never the details themselves", async () => {
  vault.contacts = [contactNamed("c1", "Asha Rao", { relation: "Sister", emails: ["asha@example.test", "asha.work@example.test"], phones: ["+351 900 000 000"] })];
  show(VaultContacts);
  await says("Asha Rao");
  expect(onScreen()).toContain("Sister");
  expect(onScreen()).toContain("2 emails, 1 phone");
  expect(onScreen()).not.toContain("asha@example.test");
  expect(onScreen()).not.toContain("+351");
});

it("puts the line under the contacts only once they are in, so it is not pushed down", async () => {
  vault.contacts = [contactNamed("c1", "Asha Rao"), contactNamed("c2", "Ben Rao")];
  const release = hold();
  show(VaultContacts);
  await says("Add contact");
  expect(onScreen()).not.toContain("Bots ask for one detail");
  release();
  await says("Ben Rao");
  expect(onScreen().indexOf("Bots ask for one detail")).toBeGreaterThan(onScreen().indexOf("Ben Rao"));
});
