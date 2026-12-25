import { useEffect, useState } from "react";

import { useRereadOn } from "@/lib/list-changes";
import { botAppScope } from "@/lib/bot-app-access";
import { t } from "@/lib/i18n";
import { THIS_DEVICE } from "@/lib/device-facts";
import { apiOf } from "@/lib/device-api";
import type { Bot } from "@/state/store";
import { appListingsById } from "@/lib/app-listings";
import { preloadConnectedApps, useConnectedApps, connectedAppIds, type ConnectedApps } from "@/lib/connected-apps";
import { appLogoAddress, listingDomain } from "@/lib/site-icon";
import type { ConnectorScope } from "../../../../../packages/shared/connector-scopes";
import { EMAIL_SLUG, type EmailStatus } from "../../../../../packages/shared/email";
import { needsNothing } from "../connect-apps/use-app-connections";
import type { AppCard } from "../ServiceIcon";

export interface BotApp {
  slug: string;
  label: string;
  blurb: string;
  card: Pick<AppCard, "logo" | "domain" | "label">;
  scope: ConnectorScope | null;
  included?: true;
}

export interface BotApps {
  phase: "loading" | "ready" | "unknown";
  apps: BotApp[];
  connectedSlugs: string[];
}

export async function loadAppCards(): Promise<Map<string, AppCard>> {
  const listings = await appListingsById().catch(() => null);
  return new Map([...(listings?.values() ?? [])].map((listing) => [listing.id, {
    slug: listing.id, label: listing.label, blurb: listing.about, logo: appLogoAddress(listing.id), domain: listingDomain(listing.website),
    ...(needsNothing(listing) ? { included: true as const } : {}),
  }]));
}

function slugLabel(slug: string): string {
  return slug.charAt(0).toUpperCase() + slug.slice(1).replace(/[_-]+/g, " ");
}

export function emailAppCard(): Pick<AppCard, "logo" | "domain" | "label"> & { blurb: string } {
  return { logo: null, domain: null, label: t("email.title"), blurb: t("email.description") };
}

export function botAppsFrom(
  bot: Pick<Bot, "composio" | "connectorScopes" | "connectorTools">,
  connected: ConnectedApps,
  cards: ReadonlyMap<string, AppCard>,
  email: EmailStatus | null = null,
): BotApps {
  if (connected.state === "unread") return { phase: "loading", apps: [], connectedSlugs: [] };
  if (connected.state === "home-offline" || connected.state === "failed") return { phase: "unknown", apps: [], connectedSlugs: [] };
  const included = [...cards.values()].filter((card) => card.included).map((card) => card.slug);
  const connectedSlugs = [...new Set([...connectedAppIds(connected.accounts), ...included])];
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
      ...(card?.included ? { included: true as const } : {}),
    };
  });
  return { phase: "ready", apps, connectedSlugs };
}

export function useBotApps(bot: Bot): BotApps {
  const deviceId = bot.device?.id ?? THIS_DEVICE;
  const connected = useConnectedApps(deviceId);
  const [cards, setCards] = useState<ReadonlyMap<string, AppCard>>(new Map());
  const [mailbox, setMailbox] = useState<{ deviceId: string; email: EmailStatus } | null>(null);
  const [reads, setReads] = useState(0);
  useRereadOn(["connected-apps", "mailboxes"], () => setReads((count) => count + 1));
  useEffect(() => {
    let alive = true;
    void preloadConnectedApps({ device: deviceId, force: reads > 0 });
    void loadAppCards().then((found) => { if (alive) setCards(found); });
    apiOf(deviceId)<EmailStatus>("/api/email").then((email) => { if (alive) setMailbox({ deviceId, email }); }).catch(() => {});
    return () => { alive = false; };
  }, [deviceId, reads]);
  return botAppsFrom(bot, connected, cards, mailbox?.deviceId === deviceId ? mailbox.email : null);
}
