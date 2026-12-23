import { useEffect, useState } from "react";

import { MausAvatar } from "../Avatar";
import { usePrefersReducedMotion } from "../mascot-clock";

/** The tour's own tako, holding what the step is about. */
export function TourTako({ look }: { look: "laptop" | "book" }) {
  return <MausAvatar color="plum" size={84} look={look} state="working" />;
}

const HOP_MS = 2_200;
const LEFT = [
  { color: "pink", size: 56, body: "squat", look: "glasses", hopAt: 900 },
  { color: "blue", size: 64, body: "tall", look: "headphones", hopAt: 500 },
] as const;
const RIGHT = [
  { color: "orange", size: 64, body: "regular", look: "mug", hopAt: 700 },
  { color: "teal", size: 56, body: "ball", look: "wink", hopAt: 1_100 },
] as const;

function TeamMate({ hopAt, ...tako }: (typeof LEFT | typeof RIGHT)[number]) {
  const still = usePrefersReducedMotion();
  const [hopping, setHopping] = useState(false);
  useEffect(() => {
    if (still) return;
    const timers = [setTimeout(() => setHopping(true), hopAt), setTimeout(() => setHopping(false), hopAt + HOP_MS)];
    return () => {
      timers.forEach(clearTimeout);
      setHopping(false);
    };
  }, [still, hopAt]);
  return <MausAvatar {...tako} state={hopping ? "happy" : "idle"} idleBeats />;
}

/** The hello's team: the middle one flips, then the others hop one after another. */
export function TourTeam() {
  return (
    <span className="flex items-end gap-1">
      {LEFT.map((tako) => <TeamMate key={tako.color} {...tako} />)}
      <MausAvatar color="plum" size={88} state="excited" idleBeats />
      {RIGHT.map((tako) => <TeamMate key={tako.color} {...tako} />)}
    </span>
  );
}
