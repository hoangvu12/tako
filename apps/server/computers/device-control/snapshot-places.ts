import type { DesktopAnswer } from "./desktop-session.ts";
import { programTool, type ProgramCall } from "./desktop-tools.ts";

const withoutPlaces = (text: string) => JSON.stringify(JSON.parse(text, (key, value) => (key === "bounds" ? undefined : value)));

/** agent-desktop 1.4.1 keeps where an element is only when the snapshot also prints it, and then `compact` leaves nothing out. */
export async function snapshotKeepingPlaces(asked: ProgramCall, run: (call: ProgramCall) => Promise<DesktopAnswer>): Promise<DesktopAnswer> {
  const { include_bounds, compact } = asked.arguments;
  if (asked.name !== programTool("snapshot") || include_bounds || compact) return run(asked);
  const answer = await run({ ...asked, arguments: { ...asked.arguments, include_bounds: true } });
  if (answer.isError) return answer;
  return { ...answer, content: answer.content.map((part) => (part.type === "text" ? { ...part, text: withoutPlaces(part.text) } : part)) };
}
