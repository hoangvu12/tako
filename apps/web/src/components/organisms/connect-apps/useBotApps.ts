import { useMemo } from "react";

import { botAppScope } from "@/lib/bot-app-access";
import { t } from "@/lib/i18n";
import { useAppListings } from "@/state/server-data/app-catalog";
import { connectedAppIds, useConnectedApps, type ConnectedApps } from "@/state/server-data/connected-apps";
import { useMailboxes } from "@/state/server-data/mailboxes";
import type { Bot } from "@/state/store";
import { listingDomain } from "@/lib/site-icon";
import type { ConnectorScope } from "../../../../../../packages/shared/connector-scopes";
import { EMAIL_SLUG, type EmailStatus } from "../../../../../../packages/shared/email";
import { needsNothing } from "./use-app-connections";
import type { AppCard } from "@/components/atoms/icons/ServiceIcon";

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

export function useAppCards(): ReadonlyMap<string, AppCard> {
  const listings = useAppListings().value;
  return useMemo(() => new Map((listings ?? []).map((listing) => [listing.id, {
    slug: listing.id, label: listing.label, blurb: listing.about, logo: listing.logo, domain: listingDomain(listing.website),
    ...(needsNothing(listing) ? { included: true as const } : {}),
  }])), [listings]);
}

function slugLabel(slug: string): string {
  return slug.charAt(0).toUpperCase() + slug.slice(1).replace(/[_-]+/g, " ");
}

export function emailAppCard(): Pick<AppCard, "logo" | "domain" | "label"> & { blurb: string } {
  return { logo: null, domain: null, label: t("email.title"), blurb: t("email.description") };
}

export function botAppsFrom(
  bot: Pick<Bot, "composio" | "connectorScopes" | "connectorTools">,
  connected: Pick<ConnectedApps, "state" | "known" | "accounts">,
  cards: ReadonlyMap<string, AppCard>,
  email: EmailStatus | null = null,
): BotApps {
  if (connected.state === "unread") return { phase: "loading", apps: [], connectedSlugs: [] };
  if (connected.state === "home-offline" || (connected.state === "failed" && !connected.known)) return { phase: "unknown", apps: [], connectedSlugs: [] };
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
  const connected = useConnectedApps(), cards = useAppCards(), listings = useAppListings(), mailboxes = useMailboxes();
  const isWaiting = (!listings.value && !listings.failed) || (!mailboxes.status && !mailboxes.failed);
  return botAppsFrom(bot, isWaiting ? { ...connected, state: "unread" } : connected, cards, mailboxes.status);
}
