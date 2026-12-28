import { useState } from "react";
import { ChevronDown, ChevronRight, Repeat } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { isAsking } from "@/lib/device-parts";
import { useHeldList, useKeptOrder } from "@/lib/kept-rows";
import { botsAskedSince, sharePercent, type BatteryRow } from "@/lib/spend";
import { formatTokens } from "@/lib/usage";
import { formatCost } from "@/lib/usage-trace";
import { MASCOT_INK } from "@/lib/mascot";
import { useBattery } from "@/state/server-data/usage";
import { useStore } from "@/state/store";
import { Pressable } from "@/components/atoms/Pressable";
import { BotAvatar } from "@/components/atoms/Avatar";
import { Rows, RowSection } from "@/components/molecules/RowGroup";
import { NavRow, NoteRow, rowCls } from "@/components/molecules/Row";
import { DevicesHeard } from "@/components/organisms/computers/DevicesHeard";
import { HeldPlaces, RoomBelow } from "@/components/molecules/HeldPlaces";
import { MissingDevicesRow } from "@/components/molecules/MissingDevicesLine";
import { OffWhen } from "@/components/organisms/app-frame/OfflineDevice";
import { DeviceSplit, likelyRowsInSplit, rowsInSplit } from "./DeviceSplit";
import { SpendCap } from "./SpendCap";
import { EmptyNote } from "@/components/molecules/EmptyNote";
import { LoadFailed, NotRefreshed } from "@/components/molecules/LoadFailed";

const SHOWN = 6;
const WEEK_MS = 7 * 24 * 3_600_000;

export function BatteryCard() {
  const { state } = useStore();
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const battery = useBattery(), report = battery.value;
  const bots = report?.rows.filter((row) => row.kind === "bot") ?? [];
  const routinesOf = (botId: string) => report?.rows.filter((row) => row.kind === "routine" && row.botId === botId) ?? [];
  const withRoutines = (row: BatteryRow) => [row, ...routinesOf(row.id)];
  const shown = useKeptOrder(all ? bots : bots.slice(0, SHOWN), (bot) => bot.id);
  const asking = isAsking(report);
  const { shows, places, roomBelow } = useHeldList("tako-usage-rows", {
    known: report !== null, asking, rows: bots.slice(0, SHOWN).flatMap(withRoutines).length, fixedRows: report ? rowsInSplit(report.devices, report) : 0,
    firstGuess: likelyRowsInSplit(state.bots) + Math.min(SHOWN, botsAskedSince(state.bots, Date.now() - WEEK_MS)),
  });
  const amount = (row: Pick<BatteryRow, "usd" | "tokens">) => (report?.basis === "usd" ? formatCost(row.usd) : formatTokens(row.tokens));

  const line = (row: BatteryRow, nested: boolean) => {
    const key = `${row.kind}:${row.id}`;
    const Chevron = open === key ? ChevronDown : ChevronRight;
    const bot = row.kind === "bot" ? state.bots.find((one) => one.id === row.id) : undefined;
    return (
      <li key={key}>
        <Pressable look="row" aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)} data-battery-row={key}
          className={cn(rowCls, "grid grid-cols-[minmax(0,1fr)_auto_auto] gap-3 text-label sm:grid-cols-[minmax(0,11rem)_1fr_auto_auto]")}>
          <span className={cn("flex min-w-0 items-center text-ink", nested ? "gap-2 ps-[calc(24px+var(--row-gap,8px))]" : "gap-[var(--row-gap,8px)]")}>
            {bot ? <BotAvatar bot={bot} state="idle" size={24} animated={false} /> : row.kind === "routine" ? <Repeat size={13} aria-hidden="true" className="shrink-0 text-ink-tertiary" /> : null}
            <span className="min-w-0">
              <span className="flex items-baseline gap-1.5"><span className="truncate">{bot?.name ?? row.name}</span></span>
              {row.capUsd !== undefined && <span className="block truncate text-small text-ink-secondary">{t("usage.cap.amount", { amount: formatCost(row.capUsd) })}</span>}
            </span>
          </span>
          <span className={cn("overflow-hidden rounded-full bg-ink/[0.06] max-sm:hidden", nested ? "h-1" : "h-1.5")} aria-hidden="true">
            <span className="block h-full rounded-full" style={{ width: `${Math.max(2, row.share * 100)}%`, background: bot ? MASCOT_INK[bot.color] ?? MASCOT_INK.blue : "color-mix(in srgb, var(--color-ink) 35%, transparent)", opacity: nested ? 0.55 : 0.85 }} />
          </span>
          <span className="min-w-[6.5rem] text-end tabular-nums text-ink-secondary">
            <span className={nested ? "text-ink-secondary" : "text-ink"}>{amount(row)}</span>
            <span className="ms-1.5 inline-block min-w-[2.5rem] text-small text-ink-tertiary">{sharePercent(row.share)}</span>
          </span>
          <Chevron size={14} aria-hidden="true" className="-ms-1 -me-0.5 text-ink-tertiary rtl:-scale-x-100" />
        </Pressable>
        {open === key && (
          <div className="px-[var(--row-x,8px)] pb-2 ps-[calc(var(--row-x,8px)+24px+var(--row-gap,8px))]">
            <OffWhen off={state.bots.find((one) => one.id === (row.kind === "bot" ? row.id : row.botId))?.deviceOffline}>
              <SpendCap kind={row.kind} id={row.id} capUsd={row.capUsd} />
            </OffWhen>
          </div>
        )}
      </li>
    );
  };

  return (
    <RowSection className="flex flex-col" label={t("usage.battery.title")} footnote={report?.basis === "tokens" && report.rows.length ? t("usage.battery.tokensNote") : undefined} data-settings-block="battery" action={<>{shows === "list" && <DevicesHeard of={report} />}<NotRefreshed of={battery} /></>}>
      <Rows>
        {!report && battery.failed ? <LoadFailed askAgain={battery.askAgain}>{t("usage.battery.failed")}</LoadFailed>
          : shows === "list" ? (
            <ul className="contents">
              {report && <DeviceSplit total={amount({ usd: report.totalUsd, tokens: report.totalTokens })} devices={report.devices?.map((device) => ({ ...device, amount: amount(device) }))} heard={report} />}
              {shown.flatMap(withRoutines).map((row) => line(row, row.kind === "routine"))}
              <HeldPlaces count={places} />
            </ul>
          )
          : !report || shows === "checking" ? <NoteRow>{t("common.checking")}</NoteRow>
          : report.missingDevices?.length ? <MissingDevicesRow devices={report.missingDevices} />
          : <EmptyNote tako={{ look: "mug", state: "sleeping" }} title={t("empty.battery.title")} className="py-6">{t("empty.battery.hint")}</EmptyNote>}
        {bots.length > SHOWN && !all && <NavRow drill={false} title={t("usage.battery.all", { count: String(bots.length) })} onClick={() => setAll(true)} />}
      </Rows>
      <RoomBelow rows={roomBelow} />
    </RowSection>
  );
}
