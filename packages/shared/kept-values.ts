/** The value of one device that did not win when two devices held different ones: kept until the person uses or removes it. */
export interface KeptValue {
  id: string;
  of: "setting" | "contact" | "mailbox";
  /** The contact's or the mailbox's name, or the setting's key. */
  name: string;
  /** The contact, mailbox or setting it is another version of. */
  entry: string;
  /** The device it came from. */
  from: string;
  /** When it was saved there; 0 when that is not known. */
  at: number;
  /** Only a setting shows its value: a contact is personal and a mailbox holds a password. */
  value?: unknown;
}
