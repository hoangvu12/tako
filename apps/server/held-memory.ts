export interface HeldMemory { asFirstSent: string; savedSince: string }

const guideOf = (memory: string) => memory.trimStart().split("\n\n", 1)[0];
const isFact = (line: string) => line.startsWith("- ");

function factsAddedTo(held: string, now: string): string {
  const known = new Set(held.split("\n"));
  const groups = now.split("\n\n").flatMap((group) => {
    const [heading, ...lines] = group.split("\n");
    const added = lines.filter((line) => isFact(line) && !known.has(line));
    return added.length ? [[heading, ...added].join("\n")] : [];
  });
  return groups.length ? `\n\nSaved to your memory since the list in your instructions was made:\n\n${groups.join("\n\n")}` : "";
}

export function createHeldMemory() {
  const conversations = new Map<string, string>();
  return {
    forTurn(threadId: string, now: string, { compacting, saved }: { compacting: boolean; saved: () => readonly { text: string }[] }): HeldMemory {
      const held = conversations.get(threadId);
      const outdated = () => {
        if (guideOf(held!) !== guideOf(now)) return true;
        const shown = new Set(now.split("\n")), missing = held!.split("\n").filter((line) => isFact(line) && !shown.has(line));
        if (!missing.length) return false;
        const facts = saved();
        return missing.some((line) => !facts.some(({ text }) => line.includes(text)));
      };
      if (held === undefined || (!compacting && outdated())) {
        conversations.set(threadId, now);
        return { asFirstSent: now, savedSince: "" };
      }
      return { asFirstSent: held, savedSince: factsAddedTo(held, now) };
    },
    release: (threadId: string): void => void conversations.delete(threadId),
  };
}
