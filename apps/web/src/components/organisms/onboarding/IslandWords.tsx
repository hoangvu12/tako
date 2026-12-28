import { AnimatePresence, motion } from "motion/react";
import { TakoAvatar } from "@/components/atoms/Avatar";
import { FADE, FADE_OUT } from "@/ambient/shared";
import { t } from "@/lib/i18n";
import { BAR_H, BOTS, DOT, faceOf, PANEL_W, SHAPES, STATUS_WORD, type Shown } from "./island-demo";

function StatusWord({ status }: { status: Shown }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-[5px] whitespace-nowrap text-note font-normal text-ink-secondary">
      <span aria-hidden className="size-1.5 rounded-full" style={{ background: DOT[status] ?? "rgb(245 245 245 / 0.8)" }} />
      {t(STATUS_WORD[status])}
    </span>
  );
}

export function IslandWords({ shows, bot, statusOf, reduced }: { shows: "nothing" | "one-bot" | "every-bot"; bot: number; statusOf: (index: number) => Shown; reduced: boolean }) {
  const focus = BOTS[bot]!, focusStatus = statusOf(bot);
  return (
    <AnimatePresence initial={false}>
      {shows === "one-bot" && (
        <motion.div key="peek" aria-live="polite" className="pointer-events-none absolute" style={{ left: (PANEL_W - SHAPES.peek.w) / 2 + 16, top: BAR_H + 4, width: SHAPES.peek.w - 32 }}
          initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { ...FADE, delay: 0.08 } }} exit={{ opacity: 0, transition: FADE_OUT }}>
          <AnimatePresence initial={false} mode="popLayout">
            <motion.div key={`${focus.id}:${focusStatus}`}
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 4, filter: "blur(2px)" }}
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, y: -3, filter: "blur(2px)" }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}>
              <div className="flex items-center gap-2 text-label font-[550]">
                <span className="truncate">{focus.name()}</span>
                <StatusWord status={focusStatus} />
              </div>
              <p className="m-0 truncate text-small text-ink-secondary">
                {focusStatus === "celebrate" ? t("onboarding.notch.line.cheered") : t(focus.line)}
              </p>
            </motion.div>
          </AnimatePresence>
        </motion.div>
      )}
      {shows === "every-bot" && (
        <motion.ul key="open" className="pointer-events-none absolute m-0 list-none p-0" style={{ left: 12, right: 12, top: BAR_H + 6 }}
          initial="hidden" animate="shown" exit={{ opacity: 0, transition: FADE_OUT }}
          variants={{ hidden: { opacity: 0 }, shown: { opacity: 1, transition: { ...FADE, delay: 0.05, staggerChildren: 0.03 } } }}>
          {BOTS.map((bot, index) => (
            <motion.li key={bot.id} variants={{ hidden: { opacity: 0, y: reduced ? 0 : 6 }, shown: { opacity: 1, y: 0 } }}
              className="flex h-11 items-center gap-2.5 rounded-window px-2">
              <TakoAvatar color={bot.color} size={26} state={faceOf(statusOf(index))} animated={!reduced} trackPointer={false} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-label font-[550]">{bot.name()}</span>
                <span className="block truncate text-note text-ink-tertiary">{t(bot.line)}</span>
              </span>
              <StatusWord status={statusOf(index)} />
            </motion.li>
          ))}
        </motion.ul>
      )}
    </AnimatePresence>
  );
}
