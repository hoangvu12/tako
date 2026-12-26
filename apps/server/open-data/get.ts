import type { FillHelp } from "../cards/maker.ts";

const CLIENT = "chat-cards/1.0";
const MOST_BYTES = 512_000;

export async function getJson(help: FillHelp, url: URL, withinMs: number): Promise<unknown> {
  let late: ReturnType<typeof setTimeout> | undefined;
  const got = await Promise.race([
    help.get(url, { limit: MOST_BYTES, partial: false, accept: (type) => type.includes("json"), headers: { accept: "application/json", "user-agent": CLIENT } }),
    new Promise<undefined>((resolve) => { late = setTimeout(() => resolve(undefined), withinMs); }),
  ]);
  clearTimeout(late);
  if (!got?.ok) return undefined;
  try {
    return JSON.parse(got.body.toString("utf8"));
  } catch {
    return undefined;
  }
}
