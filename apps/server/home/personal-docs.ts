import { join } from "node:path";

import { CONTACT_VALUES_MAX } from "../../../packages/shared/vault-contacts.ts";
import { addressHere } from "../cloud-connections.ts";
import { EMAIL_FILE, mailboxesFile, type EmailAccount, type EmailStore } from "../email/store.ts";
import { CONTACTS_FILE, contactsFile, type StoredContact, type VaultContacts } from "../host/vault-contacts.ts";
import { normName } from "../memory-library.ts";
import { fileStamp, mergeEntries, seenOf, type Entries, type SharedDoc } from "./docs.ts";
import { keep, mergeKept, seenKept, type Kept } from "./kept-values.ts";

export interface PersonalDocsDeps {
  dataDir: string;
  self(): { id: string; name: string };
  contacts: Pick<VaultContacts, "exportAll" | "importAll">;
  mailboxes: Pick<EmailStore, "exportAll" | "importAll">;
}

const DETAILS = ["emails", "phones", "addresses"] as const;
const details = (contact: StoredContact) => JSON.stringify([contact.name, contact.relation, ...DETAILS.map((field) => contact[field])]);
const plain = (value: string) => value.toLowerCase().replace(/[\s().-]/gu, "");
const shareOne = (a: readonly string[], b: readonly string[]) => a.some((value) => b.some((other) => plain(value) === plain(other)));

/** One contact out of the same person saved on two devices, or null when they may be two people. */
function samePerson(home: StoredContact, theirs: StoredContact): StoredContact | null {
  if (home.owner !== theirs.owner || normName(home.name) !== normName(theirs.name)) return null;
  if (home.relation && theirs.relation && normName(home.relation) !== normName(theirs.relation)) return null;
  if (details(home) !== details(theirs) && !shareOne(home.emails, theirs.emails) && !shareOne(home.phones, theirs.phones)) return null;
  const both = { ...home, relation: home.relation || theirs.relation };
  for (const field of DETAILS) both[field] = [...home[field], ...theirs[field].filter((value) => !shareOne(home[field], [value]))];
  if (DETAILS.some((field) => both[field].length > CONTACT_VALUES_MAX)) return null;
  return details(both) === details(home) ? home : { ...both, updatedAt: Math.max(home.updatedAt + 1, theirs.updatedAt) };
}

function contactsDoc({ dataDir, self, contacts }: PersonalDocsDeps): SharedDoc {
  const byId = (list: readonly StoredContact[]): Entries<StoredContact> => list.map((contact) => [contact.id, contact]);
  const versions = { version: (contact: StoredContact) => String(contact.updatedAt), at: (contact: StoredContact) => contact.updatedAt };
  return {
    name: "contacts",
    stamp() {
      contacts.exportAll();
      return fileStamp(join(dataDir, CONTACTS_FILE));
    },
    read() {
      const file = contacts.exportAll();
      return { ...file, contacts: file.contacts.map((contact) => ({ ...contact, changedOn: contact.changedOn ?? self().name })) };
    },
    write: (value) => contacts.importAll(value),
    merge(home, theirs, seen) {
      const ours = contactsFile.parse(home), mine = contactsFile.parse(theirs), lost: Kept<StoredContact>[] = [];
      const joined = seen ? [] : mine.contacts.filter((contact) => {
        if (ours.contacts.some((one) => one.id === contact.id)) return false;
        const at = ours.contacts.findIndex((one) => samePerson(one, contact));
        if (at >= 0) ours.contacts[at] = samePerson(ours.contacts[at]!, contact)!;
        return at >= 0;
      });
      const merged = mergeEntries(byId(ours.contacts), byId(mine.contacts.filter((contact) => !joined.includes(contact))), seen, {
        ...versions,
        lost(id, contact, winner) {
          if (details(contact) !== details(winner)) lost.push(keep(id, contact, contact.changedOn!, contact.updatedAt));
        },
      });
      return { ...ours, contacts: merged.map(([, contact]) => contact), kept: mergeKept(ours.kept, mine.kept, seen, lost) };
    },
    seen(value) {
      const file = contactsFile.parse(value);
      return { ...seenOf(byId(file.contacts), versions), ...seenKept(file.kept) };
    },
  };
}

const WORKING_FIRST = 1e15;

function mailboxesDoc({ dataDir, self, mailboxes }: PersonalDocsDeps): SharedDoc {
  const byAddress = (list: readonly EmailAccount[]): Entries<EmailAccount> => list.map((account) => [account.address.toLowerCase(), account]);
  const reachedOnlyHere = (account: EmailAccount) => addressHere(`imap://${account.imap.host}`);
  const signIn = ({ username, password, imap, smtp }: EmailAccount) => JSON.stringify([username, password, imap, smtp]);
  const versions = {
    version: (account: EmailAccount) => `${account.connectedAt}:${account.problem ?? ""}`,
    at: (account: EmailAccount) => (account.problem ? 0 : WORKING_FIRST) + account.connectedAt,
  };
  return {
    name: "mailboxes",
    stamp() {
      mailboxes.exportAll();
      return fileStamp(join(dataDir, EMAIL_FILE));
    },
    read() {
      const file = mailboxes.exportAll();
      return { ...file, accounts: file.accounts.filter((account) => !reachedOnlyHere(account)).map((account) => ({ ...account, connectedOn: account.connectedOn ?? self() })) };
    },
    write(value) {
      const own = mailboxes.exportAll().accounts.filter(reachedOnlyHere);
      const shared = mailboxesFile.parse(value);
      mailboxes.importAll({ ...shared, accounts: [...shared.accounts, ...own] });
    },
    merge(home, theirs, seen) {
      const ours = mailboxesFile.parse(home), mine = mailboxesFile.parse(theirs), lost: Kept<EmailAccount>[] = [];
      const merged = mergeEntries(byAddress(ours.accounts), byAddress(mine.accounts), seen, {
        ...versions,
        lost(address, account, winner) {
          if (signIn(account) !== signIn(winner)) lost.push(keep(address, account, account.connectedOn!.name, account.connectedAt));
        },
      });
      return { ...ours, accounts: merged.map(([, account]) => account), kept: mergeKept(ours.kept, mine.kept, seen, lost) };
    },
    seen(value) {
      const file = mailboxesFile.parse(value);
      return { ...seenOf(byAddress(file.accounts), versions), ...seenKept(file.kept) };
    },
  };
}

export const personalDocs = (deps: PersonalDocsDeps): SharedDoc[] => [contactsDoc(deps), mailboxesDoc(deps)];
