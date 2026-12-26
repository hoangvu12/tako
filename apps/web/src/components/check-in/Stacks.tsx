import { useEffect, useState, type CSSProperties, type ReactNode } from "react";

import { connectedAppIds, preloadConnectedApps, useConnectedApps } from "@/lib/connected-apps";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { BotAvatar } from "../Avatar";
import { loadAppCards } from "../bot-settings/useBotApps";
import { appLogo } from "../connect-apps/logos";
import { ServiceTile, type AppCard } from "../ServiceIcon";

const SHOWN = 6;
const RING = { "--stack-ring": "color-mix(in srgb, var(--color-ink) 4%, var(--color-app))" } as CSSProperties;

function Stack({ names, overlap, children }: { names: string[]; overlap: string; children: ReactNode }) {
  const more = names.length - SHOWN;
  return (
    <span role="img" aria-label={names.join(", ")} style={RING} className="flex shrink-0 items-center gap-1.5">
      <span className={`flex items-center ${overlap}`}>{children}</span>
      {more > 0 && <span className="tabular-nums">{t("checkIn.reads.more", { count: more })}</span>}
    </span>
  );
}

export function ConnectedAppsStack() {
  const { state, accounts } = useConnectedApps();
  const [cards, setCards] = useState<ReadonlyMap<string, AppCard>>(new Map());
  useEffect(() => {
    let alive = true;
    void preloadConnectedApps({ background: true });
    void loadAppCards().then((found) => { if (alive) setCards(found); }, () => {});
    return () => { alive = false; };
  }, []);
  if (state !== "ready") return null;
  const apps = connectedAppIds(accounts).map((id) => ({ id, label: cards.get(id)?.label ?? id, card: cards.get(id) }));
  if (apps.length === 0) return <>{t("checkIn.reads.noApps")}</>;
  return (
    <Stack names={apps.map(({ label }) => label)} overlap="[&>*+*]:-ms-[5px]">
      {apps.slice(0, SHOWN).map(({ id, label, card }) => {
        const art = appLogo(id, label);
        return <ServiceTile key={id} size={22} card={{ label, image: art?.src, padded: art?.padded, logo: card?.logo, domain: card?.domain }} className="relative shadow-[0_0_0_2px_var(--stack-ring)]" />;
      })}
    </Stack>
  );
}

export function BotsStack() {
  const { state } = useStore();
  const bots = state.bots.filter((bot) => !bot.hidden);
  return (
    <Stack names={bots.map(({ name }) => name)} overlap="[&>*+*]:-ms-[7px]">
      {bots.slice(0, SHOWN).map((bot) => (
        <span key={bot.id} className="relative flex [filter:drop-shadow(-1.5px_0_0_var(--stack-ring))_drop-shadow(0_-1px_0_var(--stack-ring))]"><BotAvatar bot={bot} size={22} label="" /></span>
      ))}
    </Stack>
  );
}
