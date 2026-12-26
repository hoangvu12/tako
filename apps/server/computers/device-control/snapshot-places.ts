import type { DesktopAnswer } from "./desktop-session.ts";
import { programTool, type ProgramCall } from "./desktop-tools.ts";

const withoutPlaces = (text: string) => JSON.stringify(JSON.parse(text, (key, value) => (key === "bounds" ? undefined : value)));

/** Unless the snapshot prints places, agent-desktop 1.4.1 keeps none for an element it recognises by name, id, value or description. */
export async function snapshotKeepingPlaces(asked: ProgramCall, run: (call: ProgramCall) => Promise<DesktopAnswer>): Promise<DesktopAnswer> {
  if (asked.name !== programTool("snapshot") || asked.arguments.include_bounds) return run(asked);
  const answer = await run({ ...asked, arguments: { ...asked.arguments, include_bounds: true } });
  if (answer.isError) return answer;
  return { ...answer, content: answer.content.map((part) => (part.type === "text" ? { ...part, text: withoutPlaces(part.text) } : part)) };
}
