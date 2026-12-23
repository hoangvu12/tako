import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Search } from "../../icons";
import type { InboxRow } from "../../../../../packages/shared/inbox";
import { t } from "@/lib/i18n";
import { closeInbox, readInboxLine, readInboxRow, refreshInbox, useInboxLine, useInboxReadFailed, useInboxSupport, useInboxView } from "@/state/inbox";
import { useStore } from "@/state/store";
import { InboxActive } from "./InboxActive";
import { InboxReading } from "./InboxReading";
import { InboxRowItem } from "./InboxRow";
import { matchesSearch, nextAfter } from "./inbox-answer";
import { listedRows } from "./inbox-view";
import { useInboxActions } from "./use-inbox-actions";

export function InboxPanel() {
  const view = useInboxView();
  const readFailed = useInboxReadFailed();
  const unsupported = useInboxSupport() === "no";
  const { dispatch } = useStore();
  const line = useInboxLine();
  const { run } = useInboxActions(view);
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
  const body = (
    <>
        {reading && view ? (
          <InboxReading view={view} row={reading} now={now} position={at >= 0 ? { index: at, count: rows.length } : null} onStep={step} />
        ) : (
          <>
            <div className="scroll-fade-list min-h-0 flex-1 overflow-y-auto">
              <label className="m-2.5 flex h-8 items-center gap-2 rounded-lg border border-transparent bg-transparent px-2.5 ">
                <Search size={14} aria-hidden="true" className="shrink-0 text-ink-tertiary" />
                <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("inbox.search")} aria-label={t("inbox.search")}
                  className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-tertiary [&::-webkit-search-cancel-button]:hidden" />
              </label>
              <div role="list" data-inbox-list aria-label={t("inbox.panel.title")} className="space-y-0.5 px-1.5 pb-1.5">
                {view === null && !unsupported
                  ? <InboxNotRead failed={readFailed} />
                  : rows.length === 0
                  ? <p className="px-4 py-8 text-center text-[13px] text-ink-secondary">{t(query.trim() && listedRows(view).length ? "inbox.noMatch" : "inbox.empty")}</p>
                  : rows.map((row) => <InboxRowItem key={row.id} row={row} now={now} onOpen={open} onAction={run} />)}
              </div>
              {!query.trim() && <InboxActive view={view} />}
            </div>
          </>
        )}
    </>
  );
  return (
    <section aria-label={t("inbox.panel.title")} data-inbox-panel onKeyDown={onKeyDown} className="flex min-h-0 min-w-0 flex-1 flex-col">
      {body}
    </section>
  );
}

function InboxNotRead({ failed }: { failed: boolean }) {
  const [trying, setTrying] = useState(false);
  if (!failed) return <p role="status" className="px-4 py-8 text-center text-[13px] text-ink-secondary">{t("inbox.loading")}</p>;
  return (
    <div role="alert" className="flex flex-col items-center gap-2.5 px-4 py-8 text-center">
      <p className="m-0 text-[13px] text-ink-secondary">{t("inbox.loadFailed")}</p>
      <button type="button" className="ui-button" disabled={trying} onClick={() => { setTrying(true); void refreshInbox().finally(() => setTrying(false)); }}>
        {t("common.tryAgain")}
      </button>
    </div>
  );
}
