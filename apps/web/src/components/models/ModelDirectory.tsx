import { useEffect, useState } from "react";
import { AnimatePresence } from "motion/react";
import { Loader2 } from "../../icons";
import { PROVIDER_SECTIONS, type ProviderSection } from "../../../../../packages/shared/model-providers";
import { searchTokens, type SearchHit } from "../../../../../packages/shared/model-search";
import { useStore } from "@/state/store";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { cachedProviders, loadProviders, placeLine, useModelSearch, type ProviderInfo, type ProvidersAnswer } from "@/lib/model-providers";
import { Card, ItemRow, NavRow } from "../ListRows";
import { SearchField } from "../ui/SearchField";
import { ConnectProviderDialog } from "./ConnectProviderDialog";
import { LoadFailedRow } from "../usage/LoadFailedRow";
import { ModelBadges } from "./ModelBadges";

const STATUS = "shrink-0 text-[12px] leading-4";

/** A catalog provider that is not one of ours, connected the same way with its own address. */
const moreProvider = (entry: ProvidersAnswer["more"][number]): ProviderInfo => ({
  id: entry.id, label: entry.label, section: "more", wire: "openai", baseUrl: "", listModels: "openai", offered: true, modelCount: entry.modelCount, connected: [],
});

export function providerStatus(provider: ProviderInfo): { text: string; tone?: "warn" } {
  if (provider.connected.length) return { text: t("models.status.connected") };
  if (provider.reason === "not-running") return { text: t("models.status.notRunning"), tone: "warn" };
  return { text: t("models.status.connect") };
}

/** Settings > Models: one search over every provider and model, and a short sheet to connect any of them where the
 * bots run. */
export function ModelDirectory() {
  const { state } = useStore();
  const [answer, setAnswer] = useState<ProvidersAnswer | null>(cachedProviders);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const [showMore, setShowMore] = useState(false);
  const [connecting, setConnecting] = useState<{ provider: ProviderInfo; model?: string } | null>(null);
  const hits = useModelSearch(query, answer !== null);

  useEffect(() => {
    let live = true;
    setFailed(false);
    loadProviders().then((next) => { if (live) setAnswer(next); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [state.instances, attempt]);

  if (!answer) {
    return (
      <Card label={t("models.directory.title")} data-settings-block="model-directory">
        {failed ? <LoadFailedRow text={t("common.loadFailed")} onRetry={() => setAttempt((n) => n + 1)} /> : (
          <div role="status" className="flex items-center gap-2 px-2 py-2 text-[13px] text-ink-tertiary">
            <Loader2 size={14} className="animate-spin" aria-hidden="true" />{t("models.directory.loading")}
          </div>
        )}
      </Card>
    );
  }

  const offered = answer.providers.filter((provider) => provider.offered);
  const byId = new Map<string, ProviderInfo>([...answer.providers.map((p) => [p.id, p] as const), ...answer.more.map((m) => [m.id, moreProvider(m)] as const)]);
  const open = (providerId: string, model?: string) => {
    const provider = byId.get(providerId);
    if (provider) setConnecting({ provider, ...(model ? { model } : {}) });
  };

  return (
    <>
      <Card label={t("models.directory.title")} data-settings-block="model-directory"
        footnote={t("models.directory.footnote", { models: answer.catalog.models.toLocaleString(), date: new Date(answer.catalog.updatedAt).toLocaleDateString() })}>
        <div className="flex flex-col gap-1.5 px-[var(--row-x,8px)] py-[var(--row-y,6px)]">
          <SearchField data-model-directory-search value={query} onChange={setQuery} label={t("models.directory.search")} />
          <p data-model-directory-place className="m-0 text-[12px] leading-4 text-ink-tertiary">{placeLine(answer.place)}</p>
        </div>
        {query.trim()
          ? <SearchResults hits={hits} query={query} onConnect={open} providers={matchingProviders([...offered, ...answer.more.map(moreProvider)], query)} />
          : (
            <>
              {PROVIDER_SECTIONS.filter((section) => section !== "more").map((section) => (
                <ProviderSectionRows key={section} section={section} providers={offered.filter((provider) => provider.section === section)} onOpen={open} />
              ))}
              {answer.more.length > 0 && (
                <NavRow title={showMore ? t("models.directory.fewer") : t("models.directory.more", { count: answer.more.length })} drill={false}
                  aria-expanded={showMore} onClick={() => setShowMore((value) => !value)} />
              )}
              {showMore && answer.more.map((entry) => (
                <NavRow key={entry.id} title={entry.label} hint={t("models.directory.modelCount", { count: entry.modelCount })}
                  value={t("models.status.connect")} onClick={() => open(entry.id)} />
              ))}
            </>
          )}
      </Card>
      <AnimatePresence>{connecting && (
        <ConnectProviderDialog key="connect-provider-dialog" provider={connecting.provider} place={answer.place} model={connecting.model} onClose={() => setConnecting(null)} />
      )}</AnimatePresence>
    </>
  );
}

function ProviderSectionRows({ section, providers, onOpen }: { section: ProviderSection; providers: ProviderInfo[]; onOpen: (id: string) => void }) {
  if (!providers.length) return null;
  return (
    <div role="group" aria-label={t(`models.section.${section}`)} data-provider-section={section} className="mt-1 flex flex-col gap-0.5">
      <div data-settings-heading="" className="px-[var(--row-x,8px)] pb-1 pt-2 text-ink-secondary">{t(`models.section.${section}`)}</div>
      {providers.map((provider) => {
        const status = providerStatus(provider);
        return (
          <NavRow key={provider.id} data-provider-row={provider.id} title={provider.label}
            hint={provider.note ?? (provider.modelCount ? t("models.directory.modelCount", { count: provider.modelCount }) : undefined)}
            value={<span className={cn(status.tone === "warn" && "text-warning")}>{status.text}</span>}
            onClick={() => onOpen(provider.id)} />
        );
      })}
    </div>
  );
}

/** Providers whose name or id has every word of the search, connected first: "minimax" finds MiniMax itself, not only
 *  its models through a router. */
export function matchingProviders(providers: readonly ProviderInfo[], query: string): ProviderInfo[] {
  const tokens = searchTokens(query);
  if (!tokens.length) return [];
  const seen = new Set<string>();
  return providers
    .filter((provider) => {
      if (seen.has(provider.id)) return false;
      seen.add(provider.id);
      // a word has to start with each search word: "llama" is a model family, not Ollama
      const words = `${provider.label} ${provider.id}`.toLowerCase().replace(/[-_./:()[\]]+/gu, " ").split(/\s+/u);
      return tokens.every((token) => words.some((word) => word.startsWith(token)));
    })
    .sort((a, b) => Number(b.connected.length > 0) - Number(a.connected.length > 0))
    .slice(0, 6);
}

function SearchResults({ hits, query, onConnect, providers }: { hits: SearchHit[] | null; query: string; onConnect: (providerId: string, model?: string) => void; providers: ProviderInfo[] }) {
  const providerRows = providers.length > 0 && (
    <div role="group" aria-label={t("models.directory.providers")} data-model-directory-providers className="mt-1 flex flex-col gap-0.5">
      <div data-settings-heading="" className="px-[var(--row-x,8px)] pb-1 pt-2 text-ink-secondary">{t("models.directory.providers")}</div>
      {providers.map((provider) => {
        const status = providerStatus(provider);
        return (
          <NavRow key={provider.id} data-provider-row={provider.id} title={provider.label}
            hint={provider.note ?? (provider.modelCount ? t("models.directory.modelCount", { count: provider.modelCount }) : undefined)}
            value={<span className={cn(status.tone === "warn" && "text-warning")}>{status.text}</span>}
            onClick={() => onConnect(provider.id)} />
        );
      })}
    </div>
  );
  if (hits === null) {
    return (
      <div role="status" className="flex items-center gap-2 px-[var(--row-x,8px)] py-2 text-[13px] text-ink-tertiary">
        <Loader2 size={14} className="animate-spin" aria-hidden="true" />{t("models.directory.searching")}
      </div>
    );
  }
  if (!hits.length) return providerRows || <p role="status" className="m-0 px-[var(--row-x,8px)] py-3 text-[13px] text-ink-secondary">{t("model.noMatch", { query: query.trim() })}</p>;
  return (
    <div data-model-directory-results className="flex flex-col">
      {providerRows}
      {hits.map((hit) => (
        <div key={`${hit.group.providerId}:${hit.group.instanceId ?? ""}`} role="group" aria-label={hit.group.label} className="mt-1 flex flex-col gap-0.5">
          <div className="flex items-center gap-2 px-[var(--row-x,8px)] pb-1 pt-2">
            <span data-settings-heading="" className="min-w-0 flex-1 truncate text-ink-secondary">{hit.group.label}</span>
            {hit.group.connected
              ? <span className={cn(STATUS, "text-ink-tertiary")}>{t("models.status.connected")}</span>
              : (
                <button type="button" data-connect-provider={hit.group.providerId} onClick={() => onConnect(hit.group.providerId)}
                  className={cn(STATUS, "rounded-[6px] px-1.5 text-ink-secondary hover:bg-ink/[0.06] hover:text-ink")}>
                  {t("models.status.connect")}
                </button>
              )}
          </div>
          {hit.models.map((model) => (
            <ItemRow key={model.id} data-panel-row={model.id} title={model.name}
              hint={<span className="flex min-w-0 items-center gap-2"><span className="truncate font-mono text-[11px]">{model.id}</span><ModelBadges model={model} /></span>} />
          ))}
          {hit.total > hit.models.length && (
            <p className="m-0 px-[var(--row-x,8px)] pb-1 text-[12px] leading-4 text-ink-tertiary">{t("models.directory.moreMatches", { count: hit.total - hit.models.length })}</p>
          )}
        </div>
      ))}
    </div>
  );
}
