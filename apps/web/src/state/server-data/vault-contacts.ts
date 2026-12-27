import { t } from "@/lib/i18n";
import type { ContactInput, VaultContact } from "../../../../../packages/shared/vault-contacts";
import { snapshotArrays } from "../api";
import { sendTo } from "./changes";
import { makeDueOn, useKeptAnswers } from "./kept-answers";
import type { Read } from "./read";
import { useRemovals, type Removals } from "./removals";
import { useAskedDevice, useRead, type Shown } from "./use-read";

interface VaultContacts {
  contacts: VaultContact[];
}

const CONTACTS: Read<VaultContacts> = {
  path: "/api/vault/contacts",
  due: { on: ["contacts"] },
  answer: (body) => snapshotArrays(body as VaultContacts, "contacts"),
};

export const useVaultContacts = (): Shown<VaultContacts> => useRead(CONTACTS);
export const useContactRemovals = (): Removals => useRemovals(CONTACTS, "contacts", t("mobile.vault.deleteError"),
  (kept, id) => ({ contacts: kept.contacts.filter((contact) => contact.id !== id) }));

export function useSaveContact(): (id: string | undefined, contact: Required<ContactInput>) => Promise<void> {
  const device = useAskedDevice(), answers = useKeptAnswers();
  return async (id, contact) => {
    await sendTo(device, id === undefined
      ? { path: CONTACTS.path, method: "POST", body: contact }
      : { path: `${CONTACTS.path}/${encodeURIComponent(id)}`, method: "PUT", body: contact });
    await makeDueOn(answers, "contacts");
  };
}
