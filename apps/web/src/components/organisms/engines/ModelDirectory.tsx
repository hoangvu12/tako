import { useState } from "react";
import { WindowPresence } from "@/components/molecules/Window";
import { PROVIDER_SECTIONS, type ProviderSection } from "../../../../../../packages/shared/model-providers";
import { searchTokens, type SearchHit } from "../../../../../../packages/shared/model-search";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { useModelCompanies, useModelSearch, type ProviderInfo, type ProvidersAnswer } from "@/state/server-data/model-companies";
import { TextButton } from "@/components/atoms/TextButton";
import { Spinner } from "@/components/atoms/Spinner";
import { Card, groupHeadCls } from "@/components/molecules/RowGroup";
import { ItemRow, NavRow } from "@/components/molecules/Row";
import { placeLine } from "./place-line";
import { SearchField } from "@/components/molecules/SearchField";
import { ConnectProviderDialog } from "./ConnectProviderDialog";
import { ModelBadges } from "./ModelBadges";
import { LoadFailed, NotRefreshed } from "@/components/molecules/LoadFailed";

const STATUS = "shrink-0 text-small";
const ownCardOnPhoneCls = "rounded-(--group-radius) [overflow:var(--group-overflow,visible)]";

const moreProvider = (entry: ProvidersAnswer["more"][number]): ProviderInfo => ({
  id: entry.id, label: entry.label, section: "more", wire: "openai", baseUrl: "", listModels: "openai", offered: true, modelCount: entry.modelCount, connected: [],
});

export function providerStatus(provider: ProviderInfo): { text: string; tone?: "warn" } {
  if (provider.connected.length) return { text: t("models.status.connected") };
  if (provider.reason === "not-running") return { text: t("models.status.notRunning"), tone: "warn" };
  return { text: t("models.status.connect") };
}

export function ModelDirectory({ ownServers = true }: { ownServers?: boolean }) {
  const { value: answer, failed, askAgain } = useModelCompanies();
  const [query, setQuery] = useState("");
  const [showMore, setShowMore] = useState(false);
  const [connecting, setConnecting] = useState<{ provider: ProviderInfo; model?: string } | null>(null);
  const hits = useModelSearch(query, answer !== null);

  if (!answer) {
    return (
      <Card data-settings-block="model-directory">
        {failed ? <LoadFailed askAgain={askAgain} /> : (
          <div role="status" className="flex items-center gap-2 px-2 py-2 text-label text-ink-tertiary">
            <Spinner />{t("models.directory.loading")}
          </div>
        )}
      </Card>
    );
  }

  const offered = answer.providers.filter((provider) => provider.offered && (ownServers || provider.section !== "custom"));
  const byId = new Map<string, ProviderInfo>([...answer.providers.map((p) => [p.id, p] as const), ...answer.more.map((m) => [m.id, moreProvider(m)] as const)]);
  const open = (providerId: string, model?: string) => {
    const provider = byId.get(providerId);
    if (provider) setConnecting({ provider, ...(model ? { model } : {}) });
  };

  return (
    <>
      <Card data-settings-block="model-directory"
        footnote={t("models.directory.footnote", { models: answer.catalog.models.toLocaleString(), date: new Date(answer.catalog.updatedAt).toLocaleDateString() })}>
        <div className={cn(ownCardOnPhoneCls, "flex flex-col gap-1.5 px-[var(--row-x,8px)] py-[var(--row-y,6px)]")}>
          <SearchField data-model-directory-search value={query} onChange={setQuery} label={t("models.directory.search")} />
          <div className="flex h-4 items-center justify-between gap-2">
            <p data-model-directory-place className="m-0 text-small text-ink-tertiary">{placeLine(answer.place)}</p>
            <NotRefreshed of={{ failed, askAgain }} />
          </div>
        </div>
        {query.trim()
          ? <SearchResults hits={hits} query={query} onConnect={open} providers={matchingProviders([...offered, ...answer.more.map(moreProvider)], query)} />
          : (
            <>
              {PROVIDER_SECTIONS.filter((section) => section !== "more").map((section) => (
                <ProviderRows key={section} heading={t(`models.section.${section}`)} data-provider-section={section} providers={offered.filter((provider) => provider.section === section)} onOpen={open} />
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
      <WindowPresence>{connecting && (
        <ConnectProviderDialog key="connect-provider-dialog" provider={connecting.provider} place={answer.place} model={connecting.model} onClose={() => setConnecting(null)} />
      )}</WindowPresence>
    </>
  );
}

function ProviderRows({ heading, providers, onOpen, ...marks }: { heading: string; "data-provider-section"?: ProviderSection; "data-model-directory-providers"?: ""; providers: ProviderInfo[]; onOpen: (id: string) => void }) {
  if (!providers.length) return null;
  return (
    <div role="group" aria-label={heading} {...marks} className="mt-1 flex flex-col gap-0.5">
      <div data-settings-heading="" className={cn(groupHeadCls, "px-(--row-x,8px) pb-1 pt-2")}>{heading}</div>
      <div className={cn(ownCardOnPhoneCls, "flex flex-col gap-0.5")}>{providers.map((provider) => {
        const status = providerStatus(provider);
        return (
          <NavRow key={provider.id} data-provider-row={provider.id} title={provider.label}
            hint={provider.note ?? (provider.modelCount ? t("models.directory.modelCount", { count: provider.modelCount }) : undefined)}
            value={<span className={cn(status.tone === "warn" && "text-warning")}>{status.text}</span>}
            onClick={() => onOpen(provider.id)} />
        );
      })}</div>
    </div>
  );
}

export function matchingProviders(providers: readonly ProviderInfo[], query: string): ProviderInfo[] {
  const tokens = searchTokens(query);
  if (!tokens.length) return [];
  const seen = new Set<string>();
  return providers
    .filter((provider) => {
      if (seen.has(provider.id)) return false;
      seen.add(provider.id);
      const words = `${provider.label} ${provider.id}`.toLowerCase().replace(/[-_./:()[\]]+/gu, " ").split(/\s+/u);
      return tokens.every((token) => words.some((word) => word.startsWith(token)));
    })
    .sort((a, b) => Number(b.connected.length > 0) - Number(a.connected.length > 0))
    .slice(0, 6);
}

function SearchResults({ hits, query, onConnect, providers }: { hits: SearchHit[] | null; query: string; onConnect: (providerId: string, model?: string) => void; providers: ProviderInfo[] }) {
  const providerRows = providers.length > 0 && <ProviderRows heading={t("models.directory.providers")} data-model-directory-providers="" providers={providers} onOpen={onConnect} />;
  if (hits === null) {
    return (
      <div role="status" className="flex items-center gap-2 px-[var(--row-x,8px)] py-2 text-label text-ink-tertiary">
        <Spinner />{t("models.directory.searching")}
      </div>
    );
  }
  if (!hits.length) return providerRows || <p role="status" className="m-0 px-[var(--row-x,8px)] py-3 text-label text-ink-secondary">{t("model.noMatch", { query: query.trim() })}</p>;
  return (
    <div data-model-directory-results className="flex flex-col">
      {providerRows}
      {hits.map((hit) => (
        <div key={`${hit.group.providerId}:${hit.group.instanceId ?? ""}`} role="group" aria-label={hit.group.label} className="mt-1 flex flex-col gap-0.5">
          <div className="flex items-center gap-2 px-[var(--row-x,8px)] pb-1 pt-2">
            <span data-settings-heading="" className={cn(groupHeadCls, "min-w-0 flex-1 truncate")}>{hit.group.label}</span>
            {hit.group.connected
              ? <span className={cn(STATUS, "text-ink-tertiary")}>{t("models.status.connected")}</span>
              : (
                <TextButton size="small" data-connect-provider={hit.group.providerId} onClick={() => onConnect(hit.group.providerId)} className="-me-1.5">
                  {t("models.status.connect")}
                </TextButton>
              )}
          </div>
          {hit.models.map((model) => (
            <ItemRow key={model.id} data-panel-row={model.id} title={model.name}
              hint={<span className="flex min-w-0 items-center gap-2"><span className="truncate font-mono text-note">{model.id}</span><ModelBadges model={model} /></span>} />
          ))}
          {hit.total > hit.models.length && (
            <p className="m-0 px-[var(--row-x,8px)] pb-1 text-small text-ink-tertiary">{t("models.directory.moreMatches", { count: hit.total - hit.models.length })}</p>
          )}
        </div>
      ))}
    </div>
  );
}
