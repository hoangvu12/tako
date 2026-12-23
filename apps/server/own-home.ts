// Security: a server counts as one person's own only where nobody else signs in, so what their app copies there reaches no one else.
import type { RequestAuth } from "./request-auth.ts";

export interface OwnServerFacts {
  /** Others sign in here: a team, an organization's members, or members on the sign-in list. */
  shared: boolean;
  /** The sign-in list's admins: addresses, or "@domain" for everyone there. */
  admins: readonly string[];
}

/** Nobody but one person signs in here: no members, and at most one admin, named by address. */
export function oneOwner(facts: OwnServerFacts): boolean {
  if (facts.shared) return false;
  return facts.admins.length === 0 || (facts.admins.length === 1 && !facts.admins[0]!.startsWith("@"));
}

/** The request is that one person's own: an admin session, by the one admin's address when the sign-in list names one. A
 * paired device carries no address; only an admin pairs one, so it is theirs. */
export function ownServerOwner(facts: OwnServerFacts, auth: RequestAuth): boolean {
  if (!oneOwner(facts) || auth.kind !== "session" || !auth.scopes.includes("admin")) return false;
  const email = auth.session.email?.trim().toLowerCase();
  return !email || facts.admins.length === 0 || facts.admins[0] === email;
}

export function createOwnHome(facts: () => OwnServerFacts) {
  return {
    owner: (auth: RequestAuth): auth is Extract<RequestAuth, { kind: "session" }> => ownServerOwner(facts(), auth),
    takesMove: () => oneOwner(facts()),
  };
}
