import { useEffect, useState } from "react";

import { botAppScope } from "@/lib/bot-app-access";
import { t } from "@/lib/i18n";
import { THIS_DEVICE } from "@/lib/device-facts";
import { apiOf } from "@/lib/device-api";
import type { Bot } from "@/state/store";
import type { ConnectorScope } from "../../../../../packages/shared/connector-scopes";
import { EMAIL_SLUG, type EmailStatus } from "../../../../../packages/shared/email";
import { connectedAppsOn, type ConnectorInventory } from "@/lib/connected-apps";
import type { ToolkitCard } from "../ServiceIcon";

export interface BotApp {
  slug: string;
  label: string;
  blurb: string;
  card: Pick<ToolkitCard, "logo" | "domain" | "label">;
  scope: ConnectorScope | null;
}

export interface BotApps {
  phase: "loading" | "ready" | "unknown";
  apps: BotApp[];
  connectedSlugs: string[];
}

const cardsRequests = new Map<string, Promise<Map<string, ToolkitCard>>>();
export function loadAppCards(deviceId = THIS_DEVICE): Promise<Map<string, ToolkitCard>> {
  const asked = cardsRequests.get(deviceId);
  if (asked) return asked;
  const request = apiOf(deviceId)("/api/connectors/catalog")
    .then((response: { cards?: ToolkitCard[] }) => new Map((response.cards ?? []).map((card) => [card.slug, card])))
    .catch(() => {
      cardsRequests.delete(deviceId);
      return new Map<string, ToolkitCard>();
    });
  cardsRequests.set(deviceId, request);
  return request;
}

function slugLabel(slug: string): string {
  return slug.charAt(0).toUpperCase() + slug.slice(1).replace(/[_-]+/g, " ");
}

/** Email is connected natively, not through the Composio inventory, so it brings its own card. */
export function emailAppCard(): Pick<ToolkitCard, "logo" | "domain" | "label"> & { blurb: string } {
  return { logo: null, domain: null, label: t("email.title"), blurb: t("email.description") };
}

export function botAppsFrom(
  bot: Pick<Bot, "composio" | "connectorScopes" | "connectorTools">,
  inventory: ConnectorInventory | null,
  cards: ReadonlyMap<string, ToolkitCard>,
  email: EmailStatus | null = null,
): BotApps {
  if (!inventory) return { phase: "loading", apps: [], connectedSlugs: [] };
  if (!inventory.authoritative) return { phase: "unknown", apps: [], connectedSlugs: [] };
  const connectedSlugs = Object.entries(inventory.services)
    .filter(([, status]) => status.connected)
    .map(([slug]) => slug);
  if (email?.state === "connected" && !connectedSlugs.includes(EMAIL_SLUG)) connectedSlugs.push(EMAIL_SLUG);
  connectedSlugs.sort((a, b) => a.localeCompare(b));
  const apps = connectedSlugs.map((slug) => {
    if (slug === EMAIL_SLUG && email?.state === "connected") {
      const { blurb, ...card } = emailAppCard();
      return { slug, label: card.label, blurb, card, scope: botAppScope(bot, slug) };
    }
    const card = cards.get(slug);
    const label = card?.label ?? slugLabel(slug);
    return {
      slug,
      label,
      blurb: card?.blurb ?? "",
      card: { logo: card?.logo ?? null, domain: card?.domain ?? null, label },
      scope: botAppScope(bot, slug),
    };
  });
  return { phase: "ready", apps, connectedSlugs };
}

interface AppsRead { inventory: ConnectorInventory | null; cards: ReadonlyMap<string, ToolkitCard>; email: EmailStatus | null }
interface DeviceApps extends AppsRead { deviceId: string }
const NOTHING_READ: AppsRead = { inventory: null, cards: new Map(), email: null };

export function useBotApps(bot: Bot): BotApps {
  const deviceId = bot.device?.id ?? THIS_DEVICE;
  const [read, setRead] = useState<DeviceApps>({ deviceId, ...NOTHING_READ });
  useEffect(() => {
    let cancelled = false;
    const note = (part: Partial<DeviceApps>) => { if (!cancelled) setRead((last) => ({ ...(last.deviceId === deviceId ? last : { deviceId, ...NOTHING_READ }), ...part })); };
    void connectedAppsOn(deviceId).then((inventory) => note({ inventory }));
    void loadAppCards(deviceId).then((cards) => note({ cards }));
    void apiOf(deviceId)("/api/email").then((email: EmailStatus) => note({ email })).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [deviceId]);

  const { inventory, cards, email } = read.deviceId === deviceId ? read : NOTHING_READ;
  return botAppsFrom(bot, inventory, cards, email);
}
