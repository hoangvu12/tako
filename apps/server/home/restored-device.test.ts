import { cpSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vite-plus/test";

import { EmailStore } from "../email/store.ts";
import { createVaultContacts } from "../host/vault-contacts.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { devicesWithHome, SHOWS } from "../testing/devices-with-home.ts";
import { applyPendingWorkspaceRestore, commitPendingWorkspaceRestore, createWorkspaceBackup, stageWorkspaceBackup } from "../workspace-backup.ts";
import { personalDocs } from "./personal-docs.ts";

const PASSWORD = "correct horse battery staple";
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); });

function folder(): string {
  const path = mkdtempSync(join(tmpdir(), "tako-restored-device-"));
  cleanups.push(() => removeTempDir(path));
  return path;
}

async function desktopAndLaptop(startFrom: Record<string, string> = {}) {
  const { devices, close } = await devicesWithHome(["desktop", "laptop"], ({ dataDir, link }, name) => {
    if (startFrom[name]) cpSync(startFrom[name], dataDir, { recursive: true });
    const contacts = createVaultContacts({ dataDir });
    const mailboxes = new EmailStore(dataDir);
    return { contacts, mailboxes, docs: personalDocs({ dataDir, self: () => ({ id: link.id, name }), contacts, mailboxes }) };
  });
  cleanups.push(close);
  return { devices, close };
}

it("a laptop restored on a new computer gets the mailboxes and contacts back from Home, and Home loses none", async () => {
  const { devices: before, close } = await desktopAndLaptop();
  before[0]!.mailboxes.put({ address: "me@shop.example", username: "me@shop.example", password: "fake-mailbox-password", imap: { host: "imap.shop.example", port: 993, secure: true }, connectedAt: 5 });
  before[0]!.contacts.save("me", { name: "Mira", relation: "", emails: ["mira@a.example"], phones: [], addresses: [] });
  const allThere = (devices: typeof before) => vi.waitFor(() => {
    for (const { contacts, mailboxes } of devices) {
      expect([contacts.list("me").map(({ name }) => name), mailboxes.list().map(({ password }) => password)]).toEqual([["Mira"], ["fake-mailbox-password"]]);
    }
  }, SHOWS);
  await allThere(before);

  const [desktop, newComputer] = [folder(), folder()];
  const exported = await createWorkspaceBackup(before[1]!.device.dataDir, { password: PASSWORD });
  const staged = await stageWorkspaceBackup(newComputer, exported.path, { password: PASSWORD });
  commitPendingWorkspaceRestore(newComputer, staged.id);
  applyPendingWorkspaceRestore(newComputer);
  cpSync(before[0]!.device.dataDir, desktop, { recursive: true });
  await close();

  const { devices: after } = await desktopAndLaptop({ desktop, laptop: newComputer });
  await allThere(after);
}, 90_000);
