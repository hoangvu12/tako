import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { EMAIL_FILE, EmailStore, type EmailAccount } from "../email/store.ts";
import { createVaultContacts } from "../host/vault-contacts.ts";
import { devicesWithHome, regularLooks, SHOWS, type Synced } from "../testing/devices-with-home.ts";
import type { LinkedDevice } from "../testing/linked-devices.ts";
import { personalDocs } from "./personal-docs.ts";

const closers: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of closers.splice(0)) await close(); });

const HOME_PASSWORD = "fake-password-of-the-desktop", LAPTOP_PASSWORD = "fake-password-of-the-laptop";
const mailbox = (address: string, password: string, connectedAt: number, more: Partial<EmailAccount> = {}): EmailAccount =>
  ({ address, username: address, password, imap: { host: "imap.shop.example", port: 993, secure: true }, connectedAt, ...more });
const contact = (name: string, more: { emails?: string[]; phones?: string[] }) => ({ name, relation: "", emails: [], phones: [], addresses: [], ...more });

function thingsOf(device: LinkedDevice, name: string) {
  const clock = { now: 1_000 };
  const contacts = createVaultContacts({ dataDir: device.dataDir, now: () => clock.now });
  const mailboxes = new EmailStore(device.dataDir);
  return { clock, contacts, mailboxes, docs: personalDocs({ dataDir: device.dataDir, self: () => ({ id: device.link.id, name }), contacts, mailboxes }) };
}
type Things = Synced<ReturnType<typeof thingsOf>>;

async function desktopAndLaptop(before: (desk: ReturnType<typeof thingsOf>, book: ReturnType<typeof thingsOf>) => void) {
  const made: ReturnType<typeof thingsOf>[] = [];
  const { devices, close } = await devicesWithHome(["desktop", "laptop"], (device, name) => {
    const things = thingsOf(device, name);
    made.push(things);
    if (made.length === 2) before(made[0]!, made[1]!);
    return things;
  });
  closers.push(close);
  return devices as [Things, Things];
}

const people = ({ contacts }: Things) => contacts.list("me").map(({ name, emails, phones }) => ({ name, emails, phones }));
const passwords = ({ mailboxes }: Things) => Object.fromEntries(mailboxes.list().map(({ address, password }) => [address, password]));

describe("the first time two devices share the person's things", () => {
  it("both have every contact, and one entry for a person saved on both", async () => {
    const both = await desktopAndLaptop((desk, book) => {
      desk.contacts.save("me", contact("Mira Rao", { emails: ["mira@a.example"] }));
      desk.contacts.save("me", contact("Sam", { phones: ["+1 555 0100"] }));
      book.contacts.save("me", contact("mira rao", { emails: ["MIRA@a.example"], phones: ["+1 555 0199"] }));
      book.contacts.save("me", contact("Sam", { phones: ["+1 555 0777"] }));
    });
    const all = [
      { name: "Mira Rao", emails: ["mira@a.example"], phones: ["+1 555 0199"] },
      { name: "Sam", emails: [], phones: ["+1 555 0100"] },
      { name: "Sam", emails: [], phones: ["+1 555 0777"] },
    ];
    await vi.waitFor(() => { for (const one of both) expect(people(one)).toEqual(all); }, SHOWS);
  }, 60_000);

  it("both have every mailbox, more than one device may connect by itself", async () => {
    const [desk, book] = await desktopAndLaptop((home, laptop) => {
      for (let n = 0; n < 7; n += 1) {
        home.mailboxes.put(mailbox(`desk${n}@shop.example`, HOME_PASSWORD, n + 1));
        laptop.mailboxes.put(mailbox(`book${n}@shop.example`, LAPTOP_PASSWORD, n + 1));
      }
    });
    await vi.waitFor(() => { for (const one of [desk, book]) expect(one.mailboxes.list()).toHaveLength(14); }, SHOWS);
  }, 60_000);

  it("a mailbox signed in differently on each uses the later one, and offers the other without showing its password", async () => {
    const [desk, book] = await desktopAndLaptop((home, laptop) => {
      home.mailboxes.put(mailbox("me@shop.example", HOME_PASSWORD, 5));
      laptop.mailboxes.put(mailbox("Me@shop.example", LAPTOP_PASSWORD, 9));
    });
    await vi.waitFor(() => {
      for (const one of [desk, book]) {
        expect(Object.values(passwords(one))).toEqual([LAPTOP_PASSWORD]);
        expect(one.mailboxes.kept.list()).toEqual([{ id: expect.any(String), of: "mailbox", name: "me@shop.example", entry: "me@shop.example", from: "desktop", at: 5 }]);
      }
    }, SHOWS);
    await book.mailboxes.kept.use(book.mailboxes.kept.list()[0]!.id);
    await vi.waitFor(() => {
      expect(passwords(desk)).toEqual({ "me@shop.example": HOME_PASSWORD });
      expect(desk.mailboxes.kept.list()).toEqual([]);
    }, SHOWS);
  }, 60_000);

  it("a mailbox that works is not replaced by a later one that stopped working", async () => {
    const both = await desktopAndLaptop((home, laptop) => {
      home.mailboxes.put(mailbox("me@shop.example", HOME_PASSWORD, 5));
      laptop.mailboxes.put(mailbox("me@shop.example", LAPTOP_PASSWORD, 9, { problem: "The mail server stopped accepting this password." }));
    });
    await vi.waitFor(() => { for (const one of both) expect([passwords(one), one.mailboxes.kept.list().length]).toEqual([{ "me@shop.example": HOME_PASSWORD }, 1]); }, SHOWS);
  }, 60_000);

  it("a mailbox whose server only one device reaches stays on that device", async () => {
    const [desk, book] = await desktopAndLaptop((home, laptop) => {
      home.mailboxes.put(mailbox("shop@shop.example", HOME_PASSWORD, 5));
      laptop.mailboxes.put(mailbox("bridge@shop.example", LAPTOP_PASSWORD, 9, { imap: { host: "127.0.0.1", port: 1143, secure: false } }));
    });
    await vi.waitFor(() => { expect(Object.keys(passwords(book)).sort()).toEqual(["bridge@shop.example", "shop@shop.example"]); }, SHOWS);
    await regularLooks(1);
    expect(Object.keys(passwords(desk))).toEqual(["shop@shop.example"]);
  }, 60_000);
});

it("what is changed and removed while Home is offline reaches Home when it is back, and a contact changed on both offers the earlier version", async () => {
  const [desk, book] = await desktopAndLaptop((home) => {
    home.contacts.save("me", contact("Mira", { emails: ["mira@a.example"] }));
    home.contacts.save("me", contact("Sam", { phones: ["+1 555 0100"] }));
  });
  await vi.waitFor(() => { expect(people(book)).toHaveLength(2); }, SHOWS);
  const [mira, sam] = book.contacts.list("me");
  desk.device.away(true);
  await vi.waitFor(() => { expect(book.device.link.devices().find((one) => !one.self)?.online).toBe(false); }, SHOWS);
  desk.clock.now = 2_000;
  desk.contacts.save("me", { id: mira!.id, ...contact("Mira", { emails: ["mira@home.example"] }) });
  book.clock.now = 3_000;
  book.contacts.save("me", { id: mira!.id, ...contact("Mira", { emails: ["mira@laptop.example"] }) });
  book.contacts.remove("me", sam!.id);
  desk.device.away(false);
  const after = [{ name: "Mira", emails: ["mira@laptop.example"], phones: [] }];
  await vi.waitFor(() => {
    for (const one of [desk, book]) expect([people(one), one.contacts.kept.list()]).toEqual([after, [expect.objectContaining({ name: "Mira", from: "desktop", at: 2_000 })]]);
  }, SHOWS);
}, 90_000);

it("a mailbox file that can't be opened is left as it is, and connecting one again there removes none elsewhere", async () => {
  const [desk, book] = await desktopAndLaptop((home) => { home.mailboxes.put(mailbox("shop@shop.example", HOME_PASSWORD, 5)); });
  await vi.waitFor(() => { expect(book.mailboxes.list()).toHaveLength(1); }, SHOWS);
  const file = join(book.device.dataDir, EMAIL_FILE);
  writeFileSync(file, "damaged");
  Object.assign(book.mailboxes, { cache: null });
  desk.mailboxes.put(mailbox("new@shop.example", HOME_PASSWORD, 6));
  await regularLooks(1);
  expect(readFileSync(file, "utf8")).toBe("damaged");
  book.mailboxes.put(mailbox("again@shop.example", LAPTOP_PASSWORD, 7));
  const all = ["again@shop.example", "new@shop.example", "shop@shop.example"];
  await vi.waitFor(() => { for (const one of [desk, book]) expect(Object.keys(passwords(one)).sort()).toEqual(all); }, SHOWS);
}, 60_000);
