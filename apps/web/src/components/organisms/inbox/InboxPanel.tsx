import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Search } from "@/icons";
import type { InboxRow } from "../../../../../../packages/shared/inbox";
import { t } from "@/lib/i18n";
import { closeInbox, readInboxLine, readInboxRow, refreshInbox, useInboxLine, useInboxReadFailed, useInboxSupport, useInboxView } from "@/state/inbox";
import { useStore } from "@/state/store";
import { InboxActive } from "./InboxActive";
import { InboxReading } from "./InboxReading";
import { InboxRowItem } from "./InboxRow";
import { matchesSearch, nextAfter } from "./inbox-answer";
import { listedRows } from "./inbox-view";
import { useInboxActions } from "./use-inbox-actions";
import { BareField } from "@/components/atoms/BareField";
import { PageNotLoaded } from "@/components/molecules/LoadFailed";
import { EmptyNote } from "@/components/molecules/EmptyNote";

export function InboxPanel() {
  const view = useInboxView();
  const readFailed = useInboxReadFailed();
  const unsupported = useInboxSupport() === "no";
  const { dispatch } = useStore();
  const line = useInboxLine();
  const { run } = useInboxActions();
  const [now, setNow] = useState(() => Date.now());
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    if (line) readInboxLine(null);
    else closeInbox(dispatch);
  };
  const reading = line ? view?.rows.find((row) => row.id === line) : undefined;
  const open = (row: InboxRow) => { readInboxRow(row); readInboxLine(row.id); };
  const rows = listedRows(view).filter((row) => matchesSearch(row, query));
  const ids = rows.map((row) => row.id);
  const at = reading ? ids.indexOf(reading.id) : -1;

  const order = useRef<string[]>([]);
  if (at >= 0) order.current = ids;
  const waited = useRef<string | null>(null);
  useEffect(() => {
    if (!reading) { waited.current = null; return; }
    if (reading.tab !== "done") { waited.current = reading.id; return; }
    if (waited.current !== reading.id) return;
    waited.current = null;
    const next = nextAfter(order.current.filter((id) => id === reading.id || ids.includes(id)), reading.id);
    const row = next ? view?.rows.find((one) => one.id === next) : undefined;
    if (row) readInboxRow(row);
    readInboxLine(row ? row.id : null);
  }, [reading, ids, view]);

  const step = (by: -1 | 1) => {
    const row = rows[at + by];
    if (row) open(row);
  };
  return (
    <section aria-label={t("inbox.panel.title")} data-inbox-panel onKeyDown={onKeyDown} className="flex min-h-0 min-w-0 flex-1 flex-col">
      {reading && view ? (
        <InboxReading row={reading} now={now} position={at >= 0 ? { index: at, count: rows.length } : null} onStep={step} />
      ) : (
        <div className="scroll-fade-list min-h-0 flex-1 overflow-y-auto">
          <label className="m-2.5 flex h-8 items-center gap-2 px-2.5">
            <Search size={14} aria-hidden="true" className="shrink-0 text-ink-tertiary" />
            <BareField type="search" value={query} onValueChange={setQuery} placeholder={t("inbox.search")} aria-label={t("inbox.search")} className="flex-1 text-label" />
          </label>
          <div role="list" data-inbox-list aria-label={t("inbox.panel.title")} className="space-y-0.5 px-1.5 pb-1.5">
            {view === null && !unsupported
              ? <InboxNotRead failed={readFailed} />
              : rows.length === 0
              ? <EmptyNote className="py-8">{t(query.trim() && listedRows(view).length ? "inbox.noMatch" : "inbox.empty")}</EmptyNote>
              : rows.map((row) => <InboxRowItem key={row.id} row={row} now={now} onOpen={open} onAction={run} />)}
          </div>
          {!query.trim() && <InboxActive view={view} />}
        </div>
      )}
    </section>
  );
}

function InboxNotRead({ failed }: { failed: boolean }) {
  return failed ? <PageNotLoaded className="py-8" askAgain={refreshInbox}>{t("inbox.loadFailed")}</PageNotLoaded> : <EmptyNote role="status" className="py-8">{t("inbox.loading")}</EmptyNote>;
}
