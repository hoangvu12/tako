import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Icon } from "@/components/atoms/icons/Icon";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown, ArrowUp, Check, Copy, Download, Maximize2, Search, WrapText } from "@/icons";
import { downloadTableCsv, numericColumns, SEARCHABLE_TABLE_ROWS, tableCsv, tableRowOrder, type TableSort } from "@/lib/table-data";
import { t } from "@/lib/i18n";
import { BareField } from "@/components/atoms/BareField";
import { IconButton } from "@/components/atoms/IconButton";
import { copyText } from "@/lib/copy-text";
import { columnMinimums, fitsColumns, unwrappedWidth } from "@/lib/table-fit";
import { cn } from "@/lib/cn";
import { phoneBridge } from "@/lib/phone-bridge";
import { Dialog } from "./Dialog";

export interface TableCell { text: string; content?: ReactNode; align?: TableAlign; vAlign?: "top" | "middle" | "bottom" }
export type TableAlign = "left" | "center" | "right" | "start" | "end";
export interface TableColumn extends TableCell { width?: number }
export interface RichTableProps {
  columns: TableColumn[];
  rows: TableCell[][];
  name?: string;
  expanded?: boolean;
  direction?: "rtl" | "ltr";
  headless?: boolean;
  card?: boolean;
}

export function TableDialog({ title, size = "wide", onClose, children }: { title: string; size?: "wide" | "fit"; onClose: () => void; children: ReactNode }) {
  const phone = phoneBridge();
  const opened = useRef(false);
  useEffect(() => {
    if (!phone || opened.current) return;
    opened.current = true;
    phone.view({ kind: "page", title, body: <div className="px-3">{children}</div> }, onClose);
  }, []);
  return phone ? null : <Dialog size={size} title={title} onClose={onClose}>{children}</Dialog>;
}

const SORT_BUTTON_PX = 28;
const NARROWEST_IN_A_WINDOW = 430;
const TABLE_CARD = "relative w-fit min-w-[min(100%,18rem)] max-w-full overflow-hidden rounded-2xl bg-(--chat-card) text-ink shadow-[0_2px_8px_var(--card-lift)]";

export function RichTable({ columns, rows, name = t("table.title"), expanded = false, direction = "ltr", headless = false, card: asCard = true }: RichTableProps) {
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [sort, setSort] = useState<TableSort>(null);
  const [wrap, setWrap] = useState(true);
  const [open, setOpen] = useState(false);
  const inChat = useRef<{ query: string; sort: TableSort }>({ query, sort });
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const values = useMemo(() => rows.map((row) => row.map((cell) => cell.text)), [rows]);
  const order = useMemo(() => tableRowOrder(values, deferredQuery, sort), [values, deferredQuery, sort]);
  useEffect(() => {
    if (copyState === "idle") return;
    const timer = setTimeout(() => setCopyState("idle"), 2500);
    return () => clearTimeout(timer);
  }, [copyState]);
  const csv = () => tableCsv(columns.map((column) => column.text), order.map((index) => values[index]!));
  const copy = async () => {
    const result = await copyText(csv());
    if (result !== "empty") setCopyState(result);
  };
  const download = () => downloadTableCsv(name, csv());
  const status = copyState !== "idle" && <span role={copyState === "failed" ? "alert" : "status"} className="sr-only">{t(copyState === "failed" ? "table.copyFailed" : "table.copied")}</span>;
  const search = (className: string) => (
    <label className={className}>
      <Search size={13} aria-hidden="true" />
      <BareField value={query} onValueChange={setQuery} aria-label={t("table.search")} placeholder={t("table.search")} className="w-full py-1 text-small" />
    </label>
  );
  const phone = phoneBridge();
  const openLarge = () => {
    inChat.current = { query, sort };
    setOpen(true);
  };
  const closeLarge = () => {
    setOpen(false);
    setQuery(inChat.current.query);
    setSort(inChat.current.sort);
  };
  const expand = () => {
    if (phone) return phone.view({ kind: "table", columns, rows, name, direction });
    openLarge();
  };
  const sortBy = (column: number) => setSort(sort?.column !== column ? { column, descending: false } : !sort.descending ? { column, descending: true } : null);
  const long = rows.length > SEARCHABLE_TABLE_ROWS;
  const tools = (
    <>
      <IconButton {...(phone ? { size: "large" } : { square: true, size: "row" })} label={t("table.copyPlain")} onClick={() => void copy()}>
        {copyState === "copied" ? <Check size={phone ? 17 : 15} /> : <Icon name="copy" size={phone ? 17 : 15} />}
      </IconButton>
      <IconButton {...(phone ? { size: "large" } : { square: true, size: "row" })} label={t("table.expand")} data-table-expand="" onClick={expand}>
        <Maximize2 size={phone ? 17 : 15} />
      </IconButton>
    </>
  );
  const card = () => (
    <div className={cn("group/table relative w-fit max-w-full", !phone && "pe-9 touch:pe-11")}>
      <div data-table-card className={TABLE_CARD} dir="ltr">
        {long && !phone && (
          <div className="flex h-10 items-center gap-2 border-b border-(--table-line) px-3.5 text-ink-tertiary">
            {search("flex min-w-24 flex-1 items-center gap-2")}
            <span role="status" className="shrink-0 text-[12px] tabular-nums">{t("table.count", { shown: order.length.toLocaleString(), total: rows.length.toLocaleString(), columns: columns.length })}</span>
          </div>
        )}
        <TableViewport columns={columns} rows={rows} order={order} name={name} wrap={wrap} large={false} sort={sort} direction={direction} headless={headless} look="card" onSort={sortBy} />
        {phone && (
          <div className="flex h-10 items-center justify-between border-t border-(--table-line) ps-3.5 text-ink-tertiary">
            <span className="text-[13px] tabular-nums">{t(rows.length === 1 ? "mobile.table.rows.one" : "mobile.table.rows", { count: rows.length.toLocaleString() })}</span>
            <div className="flex items-center gap-1">{tools}</div>
          </div>
        )}
      </div>
      {!phone && (
        <div className="absolute end-0 top-1 flex flex-col gap-1 opacity-0 touch:gap-4 transition-opacity duration-150 focus-within:opacity-100 group-hover/table:opacity-100 touch:opacity-100">
          {tools}
        </div>
      )}
      {status}
    </div>
  );
  const surface = (large: boolean) => {
    if (asCard && !large) return card();
    const small = !large && rows.length <= SEARCHABLE_TABLE_ROWS;
    const tool = open ? "drawer:size-9 drawer:[&_svg]:size-4.5" : undefined;
    const actions = <>
        {!small && <IconButton square size="row" className={tool} label={t("table.wrap")} pressed={wrap} onClick={() => setWrap(!wrap)}><WrapText size={14} /></IconButton>}
        <IconButton square size="row" className={tool} label={t("table.copy")} onClick={() => void copy()}>{copyState === "copied" ? <Check size={14} /> : <Copy size={14} />}</IconButton>
        <IconButton square size="row" className={tool} label={t("table.download")} onClick={download}><Download size={14} /></IconButton>
        {!large && <IconButton square size="row" label={t("table.expand")} onClick={openLarge}><Maximize2 size={14} /></IconButton>}
    </>;
    return (
    <div className={cn("rich-table max-w-full overflow-hidden rounded-2xl bg-(--chat-card) text-ink", open ? "min-h-0 min-w-full" : "w-fit min-w-[min(100%,var(--chat-prose-max))]", large && "flex flex-col *:shrink-0")}
      style={open ? { width: Math.max(NARROWEST_IN_A_WINDOW, unwrappedWidth(columns.map((column) => column.text), values, SORT_BUTTON_PX)) } : undefined} dir="ltr">
      {!small && <div className={cn("flex flex-wrap items-center gap-1 border-b border-(--table-line) px-2 py-1.5", open ? "ps-2.5 drawer:gap-2 drawer:ps-4 drawer:pe-1.5" : "touch:gap-x-4")}>
        {search(cn("flex min-w-24 flex-1 items-center gap-2 text-ink-secondary", !open && "px-1"))}
        {actions}
      </div>}
      <TableViewport columns={columns} rows={rows} order={order} name={name} wrap={wrap} large={large} inItsWindow={open} sort={sort} direction={direction} headless={headless}
        look="quiet" onSort={sortBy} />
      <footer className={small
        ? "flex items-center justify-end gap-0.5 border-t border-(--table-line) px-1.5 py-1 touch:gap-4 touch:px-2 text-[11px] text-ink-tertiary"
        : cn("flex flex-wrap items-center justify-between gap-2 border-t border-(--table-line) px-3 py-2 text-[11px] text-ink-secondary", open && "px-2.5 drawer:px-4")}>
        {!small && <span role="status">{t("table.count", { shown: order.length.toLocaleString(), total: rows.length.toLocaleString(), columns: columns.length })}</span>}
        {copyState !== "idle" && <span role={copyState === "failed" ? "alert" : "status"} className={small ? "me-auto ps-1.5" : undefined}>{t(copyState === "failed" ? "table.copyFailed" : "table.copied")}</span>}
        {small && actions}
      </footer>
    </div>
    );
  };
  return <><div hidden={open} className="chat-table">{surface(expanded)}</div>{open && <TableDialog size="fit" title={name} onClose={closeLarge}>{surface(true)}</TableDialog>}</>;
}

type TableLook = "quiet" | "card";

function TableViewport({ columns, rows, order, name, wrap, large, inItsWindow = false, sort, onSort, direction, headless, look }: RichTableProps & {
  order: number[]; wrap: boolean; large: boolean; inItsWindow?: boolean; sort: TableSort; onSort: (column: number) => void; look: TableLook;
}) {
  const card = look === "card";
  const cellSides = inItsWindow ? "px-2.5 drawer:first:ps-4 drawer:last:pe-4" : "px-3.5";
  const cellCls = cn("border-t border-(--table-line) py-2.5 align-top tabular-nums", cellSides);
  const scroll = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLTableSectionElement>(null);
  const [headingHeight, setHeadingHeight] = useState(40);
  useEffect(() => {
    if (!heading.current) return;
    const observer = new ResizeObserver(([entry]) => { if (entry) setHeadingHeight(entry.target.getBoundingClientRect().height); });
    observer.observe(heading.current);
    return () => observer.disconnect();
  }, []);
  const virtual = order.length > 80;
  const minimums = useMemo(() => columnMinimums(columns.map((column) => column.text), rows.map((row) => row.map((cell) => cell.text)), card ? 0 : SORT_BUTTON_PX), [columns, rows, card]);
  const available = useRef<number | null>(null);
  const fitInput = useRef({ wrap, virtual, minimums });
  fitInput.current = { wrap, virtual, minimums };
  const [, redraw] = useState(0);
  useEffect(() => {
    const element = scroll.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const before = available.current;
      available.current = element.clientWidth || null;
      if (fitsColumns({ ...fitInput.current, available: before }) !== fitsColumns({ ...fitInput.current, available: available.current })) redraw((n) => n + 1);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const fit = fitsColumns({ wrap, virtual, minimums, available: available.current });
  const widths = useMemo(() => columns.map((column, index) => column.width ?? Math.min(320, Math.max(96,
    Math.max(column.text.length, ...rows.slice(0, 100).map((row) => Math.min(40, row[index]?.text.length ?? 0))) * 7 + 40,
  ))), [columns, rows]);
  const numeric = useMemo(() => numericColumns(columns.length, rows.slice(0, 200).map((row) => row.map((cell) => cell.text))), [columns, rows]);
  const virtualizer = useVirtualizer({ count: order.length, getScrollElement: () => scroll.current, estimateSize: () => 42,
    getItemKey: (index) => order[index]!, overscan: 6, enabled: virtual, initialRect: { width: 800, height: 400 }, scrollMargin: headingHeight });
  useEffect(() => { if (scroll.current) scroll.current.scrollTop = 0; }, [order]);
  const isFiltered = order.length < rows.length;
  const heightUnfiltered = useRef<number>(undefined);
  useLayoutEffect(() => { if (inItsWindow && !isFiltered) heightUnfiltered.current = scroll.current?.offsetHeight; });
  useEffect(() => { virtualizer.measure(); }, [wrap, widths, virtualizer]);
  const items = virtual ? virtualizer.getVirtualItems() : order.map((id, index) => ({ key: id, index, start: 0, end: 0 }));
  const before = virtual && items.length ? Math.max(0, items[0]!.start - headingHeight) : 0;
  const after = virtual && items.length ? Math.max(0, virtualizer.getTotalSize() - items.at(-1)!.end + headingHeight) : 0;
  const alignment = (column: TableColumn, index: number) => column.align ?? (numeric[index] || direction === "rtl" ? "right" : "left");
  const sortLabel = (column: TableColumn, index: number) => t("table.sort", { column: column.text || index + 1 });
  const header = (column: TableColumn, index: number) => column.content ?? (column.text || <span className="sr-only">{t("table.column", { number: index + 1 })}</span>);
  const arrow = (index: number) => sort?.column === index && sort.descending ? <ArrowDown size={12} /> : <ArrowUp size={12} className={sort?.column !== index ? "opacity-35" : undefined} />;
  return <div ref={scroll} tabIndex={0} role="region" aria-label={name}
    className={cn("overflow-auto overscroll-x-contain focus-visible:outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-accent/60", large && "min-h-0 shrink! max-h-[65dvh]", inItsWindow && "drawer:max-h-none", card && !fit && "[mask-image:linear-gradient(90deg,#000_calc(100%-40px),transparent)]")}
    style={{ maxHeight: !large && (virtual || !wrap) ? 400 : undefined, height: inItsWindow && isFiltered ? heightUnfiltered.current : undefined }} data-fit={fit || undefined}>
    <table dir={direction} aria-label={name} aria-rowcount={order.length + 1} className={cn("w-full border-separate border-spacing-0 text-body", fit ? "table-auto" : "table-fixed")} style={fit ? undefined : { minWidth: widths.reduce((a, b) => a + b, 0) }}>
      {!fit && <colgroup>{widths.map((width, index) => <col key={index} style={{ width }} />)}</colgroup>}
      <thead ref={heading} hidden={headless} className="sticky top-0 z-10"><tr aria-rowindex={1}>
        {columns.map((column, index) => <th key={index} scope="col" aria-sort={sort?.column === index ? sort.descending ? "descending" : "ascending" : "none"}
          className={cn("bg-(--table-head) py-2 align-bottom text-[13px] font-medium text-ink-secondary", cellSides)} style={{ textAlign: alignment(column, index) }}>
          <div className={cn("break-words [overflow-wrap:anywhere]", !card && "flex items-center gap-1")} style={{ minWidth: fit ? minimums[index] : undefined, justifyContent: alignment(column, index) }}>
            <span dir="auto">{header(column, index)}</span>
            {!card && <IconButton square size="tight" label={sortLabel(column, index)} onClick={() => onSort(index)}>{arrow(index)}</IconButton>}
          </div>
        </th>)}
      </tr></thead>
      <tbody>
        {before > 0 && <tr aria-hidden="true"><td colSpan={columns.length} style={{ height: before, padding: 0 }} /></tr>}
        {items.map((item) => <tr key={item.key} data-index={item.index} ref={virtual ? virtualizer.measureElement : undefined} aria-rowindex={item.index + 2}
          className="hover:bg-ink/[0.025]">
          {columns.map((column, index) => {
            const cell = rows[order[item.index]!]![index];
            return <td key={index} className={cellCls} style={{ textAlign: cell?.align ?? alignment(column, index), verticalAlign: cell?.vAlign }}>
              <div dir="auto" title={!wrap ? cell?.text : undefined} className={wrap ? "whitespace-pre-wrap break-words [overflow-wrap:anywhere] [&_code]:[overflow-wrap:anywhere]" : "truncate"}>{cell?.content ?? cell?.text}</div>
            </td>;
          })}
        </tr>)}
        {after > 0 && <tr aria-hidden="true"><td colSpan={columns.length} style={{ height: after, padding: 0 }} /></tr>}
      </tbody>
    </table>
    {order.length === 0 && <p className="p-8 text-center text-sm text-ink-secondary">{t(rows.length ? "table.noResults" : "table.empty")}</p>}
  </div>;
}
