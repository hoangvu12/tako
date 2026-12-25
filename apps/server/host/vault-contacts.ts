// Security: contact details are personal data. They are sealed on disk like saved logins, never backed up, exported,
// indexed or pasted into a prompt; a bot reads one field of one contact at a time, for a task its person asked for.
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { forgetKept, keptSchema, type KeptIn } from "../home/kept-values.ts";
import { listChanged } from "../list-changes.ts";
import { writeFileAtomic } from "../atomic.ts";
import { decryptBrowserState, encryptBrowserState } from "../browser-sites.ts";
import { normName } from "../memory-library.ts";
import { CONTACT_NAME_MAX, CONTACT_VALUE_MAX, CONTACT_VALUES_MAX, type ContactField, type ContactInput, type VaultContact } from "../../../packages/shared/vault-contacts.ts";

export const CONTACTS_FILE = "contacts.json.enc";
export const CONTACTS_KEY_FILE = "contacts-key";

const values = z.array(z.string().min(1).max(CONTACT_VALUE_MAX)).max(CONTACT_VALUES_MAX);
const contactSchema = z.object({
  id: z.string().min(1),
  owner: z.string().min(1),
  name: z.string().min(1).max(CONTACT_NAME_MAX),
  relation: z.string().max(CONTACT_NAME_MAX),
  emails: values,
  phones: values,
  addresses: values,
  updatedAt: z.number(),
  changedOn: z.string().optional(),
});
export const contactsFile = z.object({ version: z.literal(1), contacts: z.array(contactSchema), kept: z.array(keptSchema(contactSchema)).default([]) });
export type ContactsFile = z.infer<typeof contactsFile>;
export type StoredContact = z.infer<typeof contactSchema>;
type Stored = StoredContact;

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/u;
const PHONE = /(?:\+|\b)\d[\d\s().-]{6,}\d\b/;
const STREET = /\b\d{1,5}[a-z]?\s+(?:[\p{L}'.-]+\s+){1,4}(?:street|st|avenue|ave|road|rd|lane|ln|boulevard|blvd|drive|dr|way|court|ct|place|pl|terrace|crescent|close|square|highway|hwy|rua|calle|avenida|strasse|straße)\b\.?/iu;
const POSTCODE = /\b(?:\d{5}(?:-\d{4})?|[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}|\d{5}-\d{3})\b/;

export function contactDetail(text: string): ContactField | null {
  if (EMAIL.test(text)) return "email";
  const phone = PHONE.exec(text)?.[0];
  if (phone && phone.replace(/\D/g, "").length >= 7 && !/^\d{4}-\d{2}-\d{2}$/.test(phone.trim())) return "phone";
  if (STREET.test(text) || (POSTCODE.test(text) && /\b(?:address|lives at|ship to|deliver to)\b/i.test(text))) return "address";
  return null;
}

function cleanList(list: unknown): string[] | null {
  if (list === undefined) return [];
  if (!Array.isArray(list) || list.length > CONTACT_VALUES_MAX) return null;
  const out = list.map((value) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "")).filter(Boolean);
  return out.length === list.length && out.every((value) => value.length <= CONTACT_VALUE_MAX) ? [...new Set(out)] : null;
}

export type ContactSave = { ok: true; contact: VaultContact; created: boolean } | { ok: false; error: string };
export type ContactLookup = { ok: true; contact: { id: string; name: string; relation: string }; field: ContactField; values: string[] }
  | { ok: false; error: string; candidates?: Array<{ id: string; name: string; relation: string }> };

export const FIELD_KEY: Record<ContactField, "emails" | "phones" | "addresses"> = { email: "emails", phone: "phones", address: "addresses" };

export function createVaultContacts(options: { dataDir: string; now?: () => number }) {
  const file = join(options.dataDir, CONTACTS_FILE);
  const keyFile = join(options.dataDir, CONTACTS_KEY_FILE);
  const now = options.now ?? Date.now;
  let cache: ContactsFile | null = null;

  const key = (create: boolean): string | null => {
    try {
      const existing = readFileSync(keyFile, "utf8").trim();
      if (/^[0-9a-f]{64}$/u.test(existing)) return existing;
    } catch {
    }
    if (!create) return null;
    const made = randomBytes(32).toString("hex");
    mkdirSync(options.dataDir, { recursive: true });
    writeFileAtomic(keyFile, `${made}\n`, { mode: 0o600 });
    return made;
  };

  const readAll = (): ContactsFile => {
    if (cache) return cache;
    if (!existsSync(file)) return (cache = { version: 1, contacts: [], kept: [] });
    const sealed = key(false);
    if (!sealed) throw new Error("The Vault contacts key is missing.");
    cache = contactsFile.parse(JSON.parse(decryptBrowserState(readFileSync(file), sealed)));
    return cache;
  };
  const read = () => readAll().contacts;

  const writeAll = (value: unknown): void => {
    const parsed = contactsFile.parse(value);
    writeFileAtomic(file, encryptBrowserState(JSON.stringify(parsed), key(true)!), { mode: 0o600 });
    cache = parsed;
    listChanged("contacts");
  };
  const write = (contacts: Stored[]) => writeAll({ ...readAll(), contacts });

  const kept: KeptIn = {
    list: () => readAll().kept.map(({ id, value, from, at }) => ({ id, of: "contact", name: value.name, entry: value.id, from, at })),
    use(id) {
      const chosen = readAll().kept.find((one) => one.id === id)!.value;
      const { changedOn: _elsewhere, ...contact } = chosen;
      writeAll({ version: 1, contacts: [...read().filter((one) => one.id !== contact.id), { ...contact, updatedAt: now() }], kept: forgetKept(readAll().kept, id) });
    },
    remove: (id) => writeAll({ ...readAll(), kept: forgetKept(readAll().kept, id) }),
  };

  const shown = ({ owner: _owner, changedOn: _device, ...contact }: Stored): VaultContact => contact;
  const brief = (contact: Stored) => ({ id: contact.id, name: contact.name, relation: contact.relation });

  function matches(owner: string, name: string): Stored[] {
    const wanted = normName(name);
    const own = read().filter((contact) => contact.owner === owner);
    const exact = own.filter((contact) => normName(contact.name) === wanted || (contact.relation && normName(contact.relation) === wanted));
    return exact.length ? exact : own.filter((contact) => normName(contact.name).split(/\s+/).includes(wanted));
  }

  return {
    kept,
    exportAll: readAll,
    importAll: writeAll,

    list(owner: string): VaultContact[] {
      return read().filter((contact) => contact.owner === owner).map(shown).sort((a, b) => a.name.localeCompare(b.name));
    },

    save(owner: string, input: ContactInput & { id?: string }, mode: "replace" | "merge" = "replace"): ContactSave {
      const name = typeof input.name === "string" ? input.name.replace(/\s+/g, " ").trim() : "";
      const relation = typeof input.relation === "string" ? input.relation.replace(/\s+/g, " ").trim() : "";
      const lists = { emails: cleanList(input.emails), phones: cleanList(input.phones), addresses: cleanList(input.addresses) };
      if (!name || name.length > CONTACT_NAME_MAX || relation.length > CONTACT_NAME_MAX) return { ok: false, error: `A contact needs a name of at most ${CONTACT_NAME_MAX} characters.` };
      if (!lists.emails || !lists.phones || !lists.addresses) return { ok: false, error: `Each kind of detail holds at most ${CONTACT_VALUES_MAX} values of at most ${CONTACT_VALUE_MAX} characters.` };
      const all = read();
      const existing = input.id ? all.find((contact) => contact.owner === owner && contact.id === input.id) : mode === "merge" ? matches(owner, name).filter((contact) => normName(contact.name) === normName(name)) : [];
      if (input.id && !existing) return { ok: false, error: "No such contact." };
      const found = Array.isArray(existing) ? existing : existing ? [existing] : [];
      if (found.length > 1) return { ok: false, error: `More than one contact is named ${name}; change the right one in Settings → Vault → Contacts.` };
      const before = found[0];
      const merged = (old: string[] | undefined, next: string[]) => mode === "merge" ? [...new Set([...(old ?? []), ...next])] : next;
      const contact: Stored = {
        id: before?.id ?? randomUUID(), owner, name, relation: relation || (mode === "merge" ? before?.relation ?? "" : ""),
        emails: merged(before?.emails, lists.emails), phones: merged(before?.phones, lists.phones), addresses: merged(before?.addresses, lists.addresses), updatedAt: now(),
      };
      const full = (["emails", "phones", "addresses"] as const).find((key) => contact[key].length > CONTACT_VALUES_MAX);
      if (full) return { ok: false, error: `${name} already has ${before?.[full].length} ${full} and a contact holds ${CONTACT_VALUES_MAX}, so nothing was saved. Ask the person which one to remove in Settings → Vault → Contacts.` };
      write([...all.filter((one) => one.id !== contact.id), contact]);
      return { ok: true, contact: shown(contact), created: !before };
    },

    remove(owner: string, id: string): boolean {
      const all = read();
      const kept = all.filter((contact) => !(contact.owner === owner && contact.id === id));
      if (kept.length === all.length) return false;
      writeAll({ version: 1, contacts: kept, kept: readAll().kept.filter((one) => one.value.id !== id) });
      return true;
    },

    lookup(owner: string, name: string, field: ContactField): ContactLookup {
      const found = matches(owner, name);
      if (!found.length) return { ok: false, error: `No contact named ${name} is in the Vault. Ask the person, and offer to save it in Vault → Contacts.` };
      if (found.length > 1) return { ok: false, error: `More than one contact fits ${name}; ask the person which one.`, candidates: found.map(brief) };
      const contact = found[0]!;
      const values = contact[FIELD_KEY[field]];
      if (!values.length) return { ok: false, error: `${contact.name} has no ${field} saved in the Vault. Ask the person for it.` };
      return { ok: true, contact: brief(contact), field, values };
    },
  };
}

export type VaultContacts = ReturnType<typeof createVaultContacts>;
