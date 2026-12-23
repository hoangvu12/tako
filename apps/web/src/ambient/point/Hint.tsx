import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { DRAWER } from "./motion";

const FIRST_AFTER_MS = 4_000, EVERY_MS = 3_500;
const SWAP = { duration: 0.7, ease: DRAWER } as const;

/** The grey words of an empty field: the first of `lines`, or while `cycles` each in turn. */
export function Hint({ lines, cycles }: { lines: readonly string[]; cycles: boolean }) {
  const [step, setStep] = useState(0);
  const key = lines.join("\n");
  useEffect(() => {
    setStep(0);
    if (!cycles) return;
    const next = () => { setStep((was) => was + 1); timer = setTimeout(next, EVERY_MS); };
    let timer = setTimeout(next, FIRST_AFTER_MS);
    return () => clearTimeout(timer);
  }, [cycles, key]);
  const line = lines[step % lines.length]!;
  return (
    <span className="point-hint" aria-hidden>
      <AnimatePresence initial={false}>
        <motion.span
          key={line}
          initial={{ opacity: 0, filter: "blur(4px)", y: 10 }}
          animate={{ opacity: 1, filter: "blur(0px)", y: 0, transition: SWAP }}
          exit={{ opacity: 0, filter: "blur(3px)", y: -8, transition: SWAP }}
        >
          {line}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
