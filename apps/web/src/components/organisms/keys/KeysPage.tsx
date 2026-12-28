import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { WindowPresence } from "@/components/molecules/Window";
import { ChevronRight } from "@/icons";
import { useStore, type ConfigStatus } from "@/state/store";
import { cn } from "@/lib/cn";
import { scrollParent, scrollWithin } from "@/lib/scroll-within";
import { t } from "@/lib/i18n";
import { Pressable } from "@/components/atoms/Pressable";
import { Button } from "@/components/atoms/Button";
import { FormDialog, rowCls } from "@/components/molecules/ListRows";
import { SearchField } from "@/components/molecules/SearchField";
import { BuiltInReplyWait, LmStudioServer } from "@/components/organisms/engines/OpenAiCompatServers";
import { KEY_CATALOG, KEY_SECTIONS, keyMatches, savedState, type KeyEntry, type KeyId, type KeySectionId } from "./key-catalog";
import { finishKeyFocus, useKeyFocus, type KeyFocusRequest } from "./key-focus";
import { AnthropicEveryClaudeBot, OpenAiCompatUrl, OpenCodeProviderKeys } from "./KeyPanels";
import { KeyActionLabel, KeyMarkIcon, KeyPlainRow, KeyRow } from "./KeyRow";
import { SIMPLE_CARD } from "@/components/molecules/SettingsPrimitives";

const HIGHLIGHT_MS = 1600;

const PANELS: Partial<Record<KeyId, () => ReactNode>> = {
  opencodeProviders: () => <OpenCodeProviderKeys />,
  lmStudio: () => <LmStudioServer />,
};

const EXTRAS: Partial<Record<KeyId, () => ReactNode>> = {
  anthropic: () => <AnthropicEveryClaudeBot />,
  openaiCompat: () => <><OpenAiCompatUrl /><BuiltInReplyWait /></>,
};
const HAS_MORE_THAN_A_KEY: ReadonlySet<KeyId> = new Set<KeyId>(["openaiCompat"]);

function connected(entry: KeyEntry, config: ConfigStatus | null | undefined): boolean {
  if (entry.kind === "uses") return false;
  const saved = savedState(entry, config);
  return saved.configured;
}

function PanelRow({ entry }: { entry: KeyEntry }) {
  const { state } = useStore();
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const saved = savedState(entry, state.config);
  const name = t(entry.labelKey);
  const hint = entry.status ? (saved.configured ? t("keys.connected") : t("keys.row.notConnected")) : t(entry.purposeKey);
  const action = saved.configured ? t("keys.row.change") : t("keys.row.setUp");
  return (
    <KeyPlainRow data-key-row={entry.id} titleId={titleId} mark={<KeyMarkIcon entry={entry} />} title={name} hint={hint}
      actions={<Button size="row" data-key-open="" aria-label={`${action}: ${name}`} onClick={() => setOpen(true)}><KeyActionLabel>{action}</KeyActionLabel></Button>}>
      <WindowPresence>{open && (
        <FormDialog key="key-panel" data-panel-modal="key-panel" title={name} description={t(entry.purposeKey)} onClose={() => setOpen(false)}>
          <div data-key-dialog={entry.id} className="flex flex-col gap-2">{PANELS[entry.id]?.()}</div>
        </FormDialog>
      )}</WindowPresence>
    </KeyPlainRow>
  );
}

function ElsewhereRow({ entry }: { entry: KeyEntry }) {
  const { state, dispatch } = useStore();
  const titleId = useId();
  const opens = entry.opens;
  const saved = savedState(entry, state.config);
  const name = t(entry.labelKey);
  return (
    <KeyPlainRow data-key-row={entry.id} titleId={titleId} mark={<KeyMarkIcon entry={entry} />} title={name}
      hint={saved.configured ? t("keys.connected") : entry.whereKey ? t(entry.whereKey) : undefined}
      actions={opens && (
        <Button size="row" data-key-open aria-label={`${t("keys.row.open")}: ${name}`}
          onClick={() => dispatch({ type: "toggleAppSettings", open: true, section: opens })}>
          <KeyActionLabel>{t("keys.row.open")}</KeyActionLabel>
        </Button>
      )} />
  );
}

export function KeyCatalogRow({ entry }: { entry: KeyEntry }) {
  if (entry.kind === "uses" && entry.uses) return <KeyRow id={entry.uses} row={entry.id} quiet compact />;
  if (entry.kind === "panel") return <PanelRow entry={entry} />;
  if (entry.kind === "elsewhere") return <ElsewhereRow entry={entry} />;
  return (
    <KeyRow id={entry.id} quiet compact setUp={HAS_MORE_THAN_A_KEY.has(entry.id)}>{EXTRAS[entry.id]?.()}</KeyRow>
  );
}

function KeySection({ id, rows, open, onToggle }: { id: KeySectionId; rows: KeyEntry[]; open: boolean; onToggle: () => void }) {
  const { state } = useStore();
  const section = KEY_SECTIONS.find((candidate) => candidate.id === id)!;
  const headId = useId();
  const bodyId = useId();
  const count = rows.filter((entry) => connected(entry, state.config)).length;
  return (
    <section data-keys-section={id} aria-labelledby={headId} className="flex flex-col gap-0.5">
      <Pressable look="row"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={onToggle} className={rowCls}>
        <span id={headId} data-row-title="" className="min-w-0 flex-1 truncate text-label text-ink">{t(section.titleKey)}</span>
        {count > 0 && <span data-panel-value="" className="shrink-0 text-label text-ink-secondary">{t("keys.section.connected", { count })}</span>}
        <ChevronRight size={14} aria-hidden="true" className={cn("-mr-0.5 shrink-0 text-ink-tertiary", open && "rotate-90")} />
      </Pressable>
      <div id={bodyId} hidden={!open} className="flex flex-col gap-0.5">
        {rows.map((entry) => <KeyCatalogRow key={entry.id} entry={entry} />)}
      </div>
    </section>
  );
}

function landOn(page: HTMLElement | null, request: KeyFocusRequest, section: KeySectionId): boolean {
  const row = request.row ? page?.querySelector<HTMLElement>(`[data-key-row="${request.row}"]`) : page?.querySelector<HTMLElement>(`[data-keys-section="${section}"]`);
  if (!row || row.closest("[hidden]")) return false;
  const scroller = scrollParent(row);
  if (scroller) scrollWithin(scroller, row, request.row ? "center" : "start", 16);
  if (!request.row) return true;
  row.querySelector<HTMLElement>("[data-key-add], [data-key-input], [data-key-replace], [data-key-open]")?.focus({ preventScroll: true });
  row.setAttribute("data-key-highlight", "");
  window.setTimeout(() => row.removeAttribute("data-key-highlight"), HIGHLIGHT_MS);
  return true;
}

export function KeysPage() {
  const { state } = useStore();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<ReadonlySet<KeySectionId>>(() => new Set());
  const pageRef = useRef<HTMLDivElement>(null);
  const focus = useKeyFocus();
  const q = query.trim().toLowerCase();

  useEffect(() => {
    if (!focus) return;
    const section = KEY_CATALOG.find((entry) => entry.id === focus.row)?.section ?? "ai";
    setQuery("");
    setOpen((current) => current.has(section) ? current : new Set([...current, section]));
    let frame = 0;
    let tries = 0;
    const attempt = () => {
      if (landOn(pageRef.current, focus, section) || ++tries > 60) finishKeyFocus(focus);
      else frame = window.requestAnimationFrame(attempt);
    };
    frame = window.requestAnimationFrame(attempt);
    return () => window.cancelAnimationFrame(frame);
  }, [focus]);

  const rows = KEY_CATALOG.filter((entry) => keyMatches(entry, q));
  const sections = KEY_SECTIONS.filter((section) => section.id !== "servers").flatMap((section) => {
    const own = rows.filter((entry) => entry.section === section.id);
    return own.length > 0 ? [{ id: section.id, rows: own }] : [];
  });

  return (
    <div ref={pageRef} data-keys-page className="flex flex-col gap-2">
      <SearchField data-keys-search value={query} onChange={setQuery} label={t("keys.search.aria")} placeholder={t("keys.search.placeholder")} />
      {sections.length === 0 ? (
        <p data-keys-empty className="px-3.5 max-sm:px-4 text-label text-ink-secondary">{t("keys.search.none", { query: query.trim() })}</p>
      ) : <div data-settings-rows="" className={cn(SIMPLE_CARD, "gap-0.5")}>{sections.map(({ id, rows: sectionRows }) => (
        <KeySection
          key={id}
          id={id}
          rows={sectionRows}
          open={q !== "" || open.has(id)}
          onToggle={() => setOpen((current) => {
            const next = new Set(current);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
          })}
        />
      ))}</div>}
      {state.config?.apiKeys?.homeOffline && <p role="status" data-keys-home-offline className="px-3.5 max-sm:px-4 text-label text-ink-secondary">{t("keys.homeOffline")}</p>}
    </div>
  );
}
