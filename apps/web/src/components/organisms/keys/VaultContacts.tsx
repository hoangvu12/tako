import { Fragment, useState, type ReactNode } from "react";
import { WindowPresence } from "@/components/molecules/Window";

import { randomUuid } from "@/lib/random-uuid";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import type { LocaleKey } from "@/locales";
import { useContactRemovals, useSaveContact, useVaultContacts } from "@/state/server-data/vault-contacts";
import {
  CONTACT_NAME_MAX, CONTACT_VALUE_MAX, CONTACT_VALUES_MAX, type ContactField, type ContactInput, type VaultContact,
} from "../../../../../../packages/shared/vault-contacts";
import { TextField } from "@/components/atoms/TextField";
import { IconButton } from "@/components/atoms/IconButton";
import { Button } from "@/components/atoms/Button";
import { Icon } from "@/components/atoms/icons/Icon";
import { askConfirm } from "@/components/molecules/ConfirmDialog";
import { KeptVersions } from "@/components/organisms/settings/KeptRows";
import { Card, LabelAction } from "@/components/molecules/RowGroup";
import { FormDialog, FormField } from "@/components/molecules/FormDialog";
import { NavRow, NoteRow } from "@/components/molecules/Row";
import { fieldLabelCls } from "@/components/molecules/GrokDialog";
import { NotRefreshed, UntilLoaded } from "@/components/molecules/LoadFailed";

const LIST_OF: Record<ContactField, "emails" | "phones" | "addresses"> = { email: "emails", phone: "phones", address: "addresses" };

const FIELD_WORDS: Record<ContactField, Record<"label" | "add" | "one" | "many" | "remove", LocaleKey>> = {
  email: { label: "settings.vault.contacts.emails", add: "settings.vault.contacts.addEmail", one: "settings.vault.contacts.oneEmail", many: "settings.vault.contacts.emailCount", remove: "settings.vault.contacts.removeEmail" },
  phone: { label: "settings.vault.contacts.phones", add: "settings.vault.contacts.addPhone", one: "settings.vault.contacts.onePhone", many: "settings.vault.contacts.phoneCount", remove: "settings.vault.contacts.removePhone" },
  address: { label: "settings.vault.contacts.addresses", add: "settings.vault.contacts.addAddress", one: "settings.vault.contacts.oneAddress", many: "settings.vault.contacts.addressCount", remove: "settings.vault.contacts.removeAddress" },
};

const FIELDS: readonly ContactField[] = ["email", "phone", "address"];

export function contactCounts(contact: Pick<VaultContact, "emails" | "phones" | "addresses">): string {
  return FIELDS.flatMap((field) => {
    const count = contact[LIST_OF[field]].length;
    if (!count) return [];
    const words = FIELD_WORDS[field];
    return [count === 1 ? t(words.one) : t(words.many, { count })];
  }).join(", ");
}

interface Line { id: string; value: string }
type Draft = { name: string; relation: string } & Record<ContactField, Line[]>;

const lineOf = (value: string): Line => ({ id: randomUuid(), value });
const draftOf = (contact: VaultContact | null): Draft => ({
  name: contact?.name ?? "",
  relation: contact?.relation ?? "",
  email: (contact?.emails ?? []).map(lineOf),
  phone: (contact?.phones ?? []).map(lineOf),
  address: (contact?.addresses ?? []).map(lineOf),
});
const filledIn = (lines: Line[]) => lines.map(({ value }) => value.trim()).filter(Boolean);

const sent = (draft: Draft): Required<ContactInput> => ({
  name: draft.name.trim(),
  relation: draft.relation.trim(),
  emails: filledIn(draft.email),
  phones: filledIn(draft.phone),
  addresses: filledIn(draft.address),
});

function ContactDialog({ contact, onClose }: { contact: VaultContact | null; onClose: () => void }) {
  const [draft, setDraft] = useState(() => draftOf(contact));
  const saveContact = useSaveContact(), removals = useContactRemovals();
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isRemoving = contact !== null && removals.busy(contact.id);

  const save = async () => {
    setIsSaving(true);
    setError(null);
    try {
      await saveContact(contact?.id, sent(draft));
      onClose();
    } catch (cause) {
      setError(friendlyError(cause, t("settings.vault.contacts.saveError")));
    } finally {
      setIsSaving(false);
    }
  };
  const remove = async () => {
    if (!contact) return;
    const sure = await askConfirm({
      title: t("settings.vault.contacts.deleteTitle", { name: contact.name }),
      body: t("settings.vault.contacts.deleteBody"),
      confirmLabel: t("settings.vault.contacts.delete"),
    });
    if (sure && await removals.remove(contact.id)) onClose();
  };
  const setLines = (field: ContactField, change: (lines: Line[]) => Line[]) => setDraft((current) => ({ ...current, [field]: change(current[field]) }));

  return (
    <FormDialog
      data-panel-modal="vault-contact"
      title={contact ? contact.name : t("settings.vault.contacts.add")}
      saveLabel={t("common.save")}
      canSave={Boolean(draft.name.trim()) && !isRemoving}
      busy={isSaving}
      error={error ?? (contact && removals.failed(contact.id)) ?? null}
      onSave={save}
      onClose={onClose}
    >
      <FormField label={t("settings.vault.contacts.name")}>
        <TextField data-autofocus data-contact-field="name" value={draft.name} maxLength={CONTACT_NAME_MAX} onValueChange={(name) => setDraft({ ...draft, name })} />
      </FormField>
      <FormField label={t("settings.vault.contacts.relation")}>
        <TextField data-contact-field="relation" value={draft.relation} maxLength={CONTACT_NAME_MAX} placeholder={t("settings.vault.contacts.relationExample")}
          onValueChange={(relation) => setDraft({ ...draft, relation })} />
      </FormField>
      {FIELDS.map((field) => {
        const lines = draft[field];
        const words = FIELD_WORDS[field];
        return (
          <fieldset key={field} data-contact-list={field} className="m-0 flex flex-col gap-1 border-0 p-0 drawer:gap-2">
            <legend className={cn(fieldLabelCls, "mb-1 drawer:mb-1.5")}>{t(words.label)}</legend>
            {lines.map(({ id, value }, index) => (
              <div key={id} className="flex items-center gap-1">
                <TextField data-contact-field={`${field}:${index}`} value={value} maxLength={CONTACT_VALUE_MAX}
                  type={field === "email" ? "email" : field === "phone" ? "tel" : "text"}
                  aria-label={`${t(words.label)} ${index + 1}`}
                  onValueChange={(next) => setLines(field, (all) => all.map((line) => line.id === id ? { id, value: next } : line))} />
                <IconButton square size="row" label={t(words.remove)} onClick={() => setLines(field, (all) => all.filter((line) => line.id !== id))}><Icon name="close" size={14} /></IconButton>
              </div>
            ))}
            {lines.length < CONTACT_VALUES_MAX && (
              <div className="ps-1 drawer:ps-2.5"><LabelAction data-panel-action={`add-${field}`} onClick={() => setLines(field, (all) => [...all, lineOf("")])}>{t(words.add)}</LabelAction></div>
            )}
          </fieldset>
        );
      })}
      {contact && (
        <div data-over-actions="" className="flex justify-start drawer:-mb-2 drawer:flex-col">
          <Button busy={isRemoving} data-contact-action="delete" disabled={isSaving} onClick={() => void remove()}>{t("settings.vault.contacts.delete")}</Button>
        </div>
      )}
    </FormDialog>
  );
}

export function useContactDialog(): { edit: (contact: VaultContact | "new") => void; dialog: ReactNode } {
  const [open, setOpen] = useState<VaultContact | "new" | null>(null);
  return {
    edit: setOpen,
    dialog: (
      <WindowPresence>
        {open && <ContactDialog key={open === "new" ? "new" : open.id} contact={open === "new" ? null : open} onClose={() => setOpen(null)} />}
      </WindowPresence>
    ),
  };
}

export function VaultContacts({ isListAboveWaiting = false }: { isListAboveWaiting?: boolean }) {
  const { value, failed, askAgain } = useVaultContacts();
  const { edit, dialog } = useContactDialog();
  const contacts = value?.contacts ?? [];

  if (isListAboveWaiting) return null;
  return (
    <>
      <Card data-settings-block="vault-contacts" label={t("settings.vault.contacts.title")}
        action={<span className="flex items-center gap-3">
          <NotRefreshed of={{ value, failed, askAgain }} />
          <LabelAction data-panel-action="add-contact" onClick={() => edit("new")}>{t("settings.vault.contacts.add")}</LabelAction>
        </span>}
        footnote={(value || failed) && t("settings.vault.contacts.footnote")}>
        {!value && <UntilLoaded of={{ failed, askAgain }} failure={t("settings.vault.contacts.loadError")} lines={2} />}
        {value && !contacts.length && <NoteRow>{t("settings.vault.contacts.empty")}</NoteRow>}
        {contacts.map((contact) => (
          <Fragment key={contact.id}>
            <NavRow data-settings-open={`contact:${contact.id}`} title={contact.name} hint={contact.relation || undefined}
              value={contactCounts(contact) || undefined} onClick={() => edit(contact)} />
            <KeptVersions of="contact" entry={contact.id} />
          </Fragment>
        ))}
      </Card>
      {dialog}
    </>
  );
}
