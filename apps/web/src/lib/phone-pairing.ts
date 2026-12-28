import type { LocaleKey } from "@/locales";
import type { Action } from "@/state/store";
import { companionBridge } from "./companion-bridge";
import { isOwnerOrAdmin, readSessionState, type SessionState } from "./session";
import { PHONE_PAIRING_ACTION as PHONE_PAIRING_WIDGET_ACTION, type WidgetNode, type WidgetRoot } from "../../../../packages/shared/widget";

export type PhonePairingTarget = "computer" | "server";

export const phonePairingSettingsAction = (): Extract<Action, { type: "toggleAppSettings" }> => ({
  type: "toggleAppSettings",
  open: true,
  section: "companion",
});

export function currentPhonePairingTarget(): PhonePairingTarget {
  return companionBridge() ? "computer" : "server";
}

export interface PhonePairingAccess {
  session: SessionState | null;
  pairingCodes: boolean;
}

export interface ConnectPhoneEntry {
  target: PhonePairingTarget;
  subtitleKey: LocaleKey;
}

const SUBTITLE: Record<PhonePairingTarget, LocaleKey> = {
  computer: "sidebar.menu.connectPhone.computer",
  server: "sidebar.menu.connectPhone.server",
};

export function connectPhoneEntry(target: PhonePairingTarget, access: PhonePairingAccess | null): ConnectPhoneEntry | null {
  if (target !== "computer" && !(access && access.pairingCodes && isOwnerOrAdmin(access.session))) return null;
  return { target, subtitleKey: SUBTITLE[target] };
}

let pending: Promise<PhonePairingAccess> | null = null;

export function loadPhonePairingAccess(fetchImpl: typeof fetch = fetch): Promise<PhonePairingAccess> {
  pending ??= readSessionState(fetchImpl).then(async (session): Promise<PhonePairingAccess> => {
    if (session.kind === "unreachable") pending = null;
    if (!isOwnerOrAdmin(session)) return { session, pairingCodes: false };
    return { session, pairingCodes: true };
  });
  return pending;
}

export function resetPhonePairingAccess(): void {
  pending = null;
}

export function takePhonePairingRequest(href: string): string | null {
  const url = new URL(href);
  if (url.searchParams.get("desktop-settings") !== "phone") return null;
  url.searchParams.delete("desktop-settings");
  return `${url.pathname}${url.search}${url.hash}`;
}

export function pairedDestination(search: string): string {
  const params = new URLSearchParams(search);
  if (params.get("desktop-settings") === "phone") return "/?desktop-settings=phone";
  const next = params.get("next");
  return next && /^\/(?!\/)/.test(next) && !next.startsWith("/pair") && !/[\\\s]/.test(next) ? next : "/";
}

const pairsPhone = (action: unknown): boolean =>
  typeof action === "object" && action !== null && (action as { type?: unknown }).type === PHONE_PAIRING_WIDGET_ACTION;

export function withoutPhonePairing(root: WidgetRoot): WidgetRoot {
  const prune = (node: WidgetNode): WidgetNode => {
    if (!Array.isArray(node.children)) return node;
    const children = node.children
      .filter((child) => !((child.type === "Button" || child.type === "ListViewItem") && pairsPhone(child.onClickAction)))
      .map(prune);
    return { ...node, children };
  };
  const pruned = prune(root);
  for (const key of ["confirm", "cancel"] as const) {
    const spec = pruned[key];
    if (typeof spec === "object" && spec !== null && pairsPhone((spec as { action?: unknown }).action)) delete pruned[key];
  }
  return pruned;
}
