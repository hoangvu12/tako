// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it } from "vite-plus/test";

import { forgetAnswers } from "@/state/server-data/kept-answers";
import { onScreen, says } from "./skills/testing/skills-screen";
import { contactNamed, leaveVault, openVault, show, vault } from "./vault-testing/vault-screen";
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
