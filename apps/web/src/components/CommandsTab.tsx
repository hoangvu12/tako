import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, CircleAlert, SquareTerminal } from "../icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { formatElapsed } from "@/lib/working-time";
import { ApiError } from "@/state/api";
import { readCommandOutput, stopCommand } from "@/state/bot-work-actions";
import type { Task } from "@/state/store";
import { FoldTree } from "./FoldTree";
import { ICON, ICON_SLOT, LINE, ROW, StopButton, STRIP_NAMES_AT, StripRows, TIME, TRAILING_SLOT, useStripMotion } from "./strip-rows";
import "./advanced/advanced.css";

export type Command = NonNullable<Task["commands"]>[number];

export type OutputsRead = ReadonlyMap<string, Command["state"]>;

interface CommandNode {
  id: string;
  runningInBranch: boolean;
  children: readonly CommandNode[];
  command: Command;
}

const NEAR_END = 8;
const READ_EVERY_MS = 1000;

type Output = { text: string; truncated: boolean } | "gone" | null;

function useCommandOutput(threadId: string, id: string, running: boolean): Output {
  const [output, setOutput] = useState<Output>(null);
  useEffect(() => {
    let shown = true, asking = false;
    const read = () => {
      if (asking || document.visibilityState !== "visible") return;
      asking = true;
      readCommandOutput(threadId, id)
        .then(({ text, truncated }) => { if (shown) setOutput({ text, truncated }); })
        .catch((error: unknown) => { if (shown && error instanceof ApiError && error.status === 404) setOutput("gone"); })
        .finally(() => { asking = false; });
    };
    read();
    const timer = running ? setInterval(read, READ_EVERY_MS) : undefined;
    document.addEventListener("visibilitychange", read);
    return () => {
      shown = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", read);
    };
  }, [threadId, id, running]);
  return output;
}

function CommandOutput({ threadId, command }: { threadId: string; command: Command }) {
  const output = useCommandOutput(threadId, command.id, command.state === "running");
  const tail = useRef<HTMLPreElement>(null);
  const followsEnd = useRef(true);
  const [linesAbove, setLinesAbove] = useState(false);
  const text = output && output !== "gone" ? output.text.replace(/\n+$/, "") : "";
  useLayoutEffect(() => {
    if (!tail.current) return;
    if (followsEnd.current) tail.current.scrollTop = tail.current.scrollHeight;
    setLinesAbove(tail.current.scrollTop > 0);
  }, [text]);
  return (
    <div data-command-output={command.id} aria-busy={output === null} className="adv-block mb-1.5 me-2 ms-8">
      <div className="adv-block-head"><pre dir="ltr" className="adv-command"><span aria-hidden="true" className="adv-prompt">$ </span>{command.command}</pre></div>
      {output !== null && output !== "gone" && output.truncated && <p className="adv-hint px-2.5 pb-1">{t("commands.cut")}</p>}
      {text
        ? <pre ref={tail} dir="ltr" tabIndex={0} className={cn("adv-output max-h-38 overflow-y-auto overscroll-contain", (linesAbove || (output !== "gone" && output?.truncated)) && "adv-output-tail")}
            onScroll={({ currentTarget: box }) => {
              followsEnd.current = box.scrollHeight - box.scrollTop - box.clientHeight < NEAR_END;
              setLinesAbove(box.scrollTop > 0);
            }}>{text}</pre>
        : output !== null && <p className="adv-empty">{t(output === "gone" ? "commands.gone" : "commands.noOutput")}</p>}
    </div>
  );
}

function CommandRow({ threadId, command, open, onOpen, now }: { threadId: string; command: Command; open: boolean; onOpen: (open: boolean) => void; now: number }) {
  const [stopping, setStopping] = useState(false);
  const running = command.state === "running";
  const stop = () => {
    setStopping(true);
    stopCommand(threadId, command.id).catch(() => {}).finally(() => setStopping(false));
  };
  return (
    <div data-started-command={command.id} data-state={command.state}>
      <div className={cn(ROW, "hover:bg-ink/[0.04]")}>
        <button type="button" aria-expanded={open} onClick={() => onOpen(!open)} className={cn(LINE, "flex-1", running ? "text-ink" : "text-ink-tertiary")}>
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
        </button>
        {running && <span className={cn(TIME, "text-ink-tertiary")}>{formatElapsed(now - command.startedAt)}</span>}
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
