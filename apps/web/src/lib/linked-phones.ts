import type { PhoneDevice } from "@/components/organisms/phone-setup/companion-types";
import type { MobileDevice } from "../../../../packages/shared/mobile-link";

export interface LinkedPhone {
  name: string;
  lastSeenAt: number;
  linked?: MobileDevice;
  pairedHere?: PhoneDevice;
}

export function joinPhones(linked: readonly MobileDevice[], pairedHere: readonly PhoneDevice[]): LinkedPhone[] {
  const onlyOne = <T extends { name: string }>(list: readonly T[], name: string) => {
    const [first, ...others] = list.filter((one) => one.name === name);
    return others.length ? undefined : first;
  };
  const joined = linked.map((phone) => {
    const same = onlyOne(linked, phone.name) && onlyOne(pairedHere, phone.name);
    return { name: phone.name, lastSeenAt: Math.max(phone.lastSeenAt, same?.lastSeenAt ?? 0), linked: phone, ...(same ? { pairedHere: same } : {}) };
  });
  const placed = new Set(joined.map((phone) => phone.pairedHere?.id));
  return [...joined, ...pairedHere.filter((phone) => !placed.has(phone.id)).map((phone) => ({ name: phone.name, lastSeenAt: phone.lastSeenAt, pairedHere: phone }))];
}
