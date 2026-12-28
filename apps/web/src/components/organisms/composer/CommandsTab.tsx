import { useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, CircleAlert, SquareTerminal } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { friendlyError } from "@/lib/plain-error";
import { formatElapsed } from "@/lib/working-time";
import { stopCommand, useCommandOutput } from "@/state/server-data/bot-work";
import type { Task } from "@/state/store";
import { useStoreRef } from "@/state/store-ref";
import { Pressable } from "@/components/atoms/Pressable";
import { FoldTree } from "@/components/molecules/FoldTree";
import { ICON, ICON_SLOT, LINE, ROW, StopButton, STRIP_NAMES_AT, StripRows, TIME, TRAILING_SLOT, useStripMotion } from "@/components/organisms/chat/strip-rows";
import { LoadFailedRow } from "@/components/molecules/LoadFailedRow";
import "@/components/organisms/advanced-turn/advanced.css";

export type Command = NonNullable<Task["commands"]>[number];

export type OutputsRead = ReadonlyMap<string, Command["state"]>;

interface CommandNode {
  id: string;
  runningInBranch: boolean;
  children: readonly CommandNode[];
  command: Command;
}

const NEAR_END = 8;

function CommandOutput({ threadId, command }: { threadId: string; command: Command }) {
  const { output, isGone, failed, askAgain } = useCommandOutput(threadId, command.id, command.state);
  const tail = useRef<HTMLPreElement>(null);
  const followsEnd = useRef(true);
  const [linesAbove, setLinesAbove] = useState(false);
  const text = output && !isGone ? output.text.replace(/\n+$/, "") : "";
  const isCut = !isGone && output?.truncated === true;
  useLayoutEffect(() => {
    if (!tail.current) return;
    if (followsEnd.current) tail.current.scrollTop = tail.current.scrollHeight;
    setLinesAbove(tail.current.scrollTop > 0);
  }, [text]);
  return (
    <div data-command-output={command.id} aria-busy={!output && !failed} className="adv-block mb-1.5 me-2 ms-8">
      <div className="adv-block-head"><pre dir="ltr" className="adv-command"><span aria-hidden="true" className="adv-prompt">$ </span>{command.command}</pre></div>
      <div className="flex h-38 flex-col">
        {isCut && <p className="adv-hint px-2.5 pb-1">{t("commands.cut")}</p>}
        {text
          ? <pre ref={tail} dir="ltr" tabIndex={0} className={cn("adv-output min-h-0 flex-1 overflow-y-auto overscroll-contain", (linesAbove || isCut) && "adv-output-tail")}
              onScroll={({ currentTarget: box }) => {
                followsEnd.current = box.scrollHeight - box.scrollTop - box.clientHeight < NEAR_END;
                setLinesAbove(box.scrollTop > 0);
              }}>{text}</pre>
          : (isGone || output) && <p className="adv-empty">{t(isGone ? "commands.gone" : "commands.noOutput")}</p>}
        {failed && !isGone && <LoadFailedRow text={t("common.loadFailed")} onRetry={() => void askAgain()} />}
      </div>
    </div>
  );
}

function CommandRow({ threadId, command, open, onOpen, now }: { threadId: string; command: Command; open: boolean; onOpen: (open: boolean) => void; now: number }) {
  const { dispatch } = useStoreRef();
  const [stopping, setStopping] = useState(false);
  const running = command.state === "running";
  const stop = () => {
    setStopping(true);
    stopCommand(threadId, command.id).catch((cause) => dispatch({ type: "error", message: friendlyError(cause), threadId })).finally(() => setStopping(false));
  };
  return (
    <div data-started-command={command.id} data-state={command.state}>
      <div className={cn(ROW, "hover:bg-ink/[0.04]")}>
        <Pressable aria-expanded={open} onClick={() => onOpen(!open)} className={cn(LINE, "flex-1", running ? "text-ink" : "text-ink-tertiary")}>
          <span className={ICON_SLOT}>
            {command.state === "failed"
              ? <CircleAlert size={ICON} aria-label={t("ambient.status.error")} />
              : <SquareTerminal size={ICON} aria-hidden="true" className={running ? "text-ink-secondary" : undefined} />}
          </span>
          <span className="flex h-5 min-w-0 flex-wrap items-center gap-x-2 overflow-hidden leading-5">
            <span dir="auto" data-command-label="" title={command.label} className={cn("max-w-full truncate", command.label === command.command && "font-mono text-[12px]")}>{command.label}</span>
            {!open && command.label !== command.command && <code dir="ltr" className="min-w-[8ch] flex-1 truncate font-mono text-[12px] text-ink-tertiary">{command.command}</code>}
          </span>
          <ChevronDown size={10} aria-hidden="true" className={cn("shrink-0 text-ink-tertiary", open && "rotate-180")} />
        </Pressable>
        {running && <span className={cn(TIME, "min-w-[8ch] text-end text-ink-tertiary")}>{formatElapsed(now - command.startedAt)}</span>}
        {running && command.canStop
          ? <StopButton label={t("commands.stop", { name: command.label })} disabled={stopping} onStop={stop} />
          : <span aria-hidden="true" className={TRAILING_SLOT} />}
      </div>
      {open && <CommandOutput threadId={threadId} command={command} />}
    </div>
  );
}

export function CommandsTab({ threadId, commands, read, onRead, now }: { threadId: string; commands: readonly Command[]; read: OutputsRead; onRead: (command: Command, on: boolean) => void; now: number }) {
  const played = useStripMotion();
  const watchedToItsEnd = (command: Command) => read.get(command.id) === "running";
  const nodes = commands.toSorted((a, b) => a.startedAt - b.startedAt)
    .map((command): CommandNode => ({ id: command.id, runningInBranch: command.state === "running" || watchedToItsEnd(command), children: [], command }));
  return (
    <StripRows>
      <FoldTree roots={nodes} level={`commands:${threadId}`} nameInsetPx={STRIP_NAMES_AT} label={t("startedWork.running")} played={played}>
        {({ command }) => <CommandRow threadId={threadId} command={command} open={read.has(command.id)} onOpen={(open) => onRead(command, open)} now={now} />}
      </FoldTree>
    </StripRows>
  );
}
