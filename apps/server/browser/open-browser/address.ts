import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

const openBrowser = z.object({
  browser: z.string().regex(/^[a-z]+$/),
  instance: z.string().regex(/^[\w-]+$/),
  port: z.number().int(),
  secret: z.string().regex(/^[0-9a-f]{64}$/),
  /** The relay's process while that browser is open. */
  pid: z.number().int().nullable(),
});

/** One browser profile that has the extension, and where its relay listens. Port and secret outlive the relay. */
export type OpenBrowser = z.output<typeof openBrowser>;

const fileOf = (folder: string, { browser, instance }: Pick<OpenBrowser, "browser" | "instance">) => join(folder, `${browser}-${instance}.json`);

function read(file: string): OpenBrowser | null {
  try { return openBrowser.parse(JSON.parse(readFileSync(file, "utf8"))); }
  catch { return null; }
}

export const savedAddress = (folder: string, which: Pick<OpenBrowser, "browser" | "instance">) => read(fileOf(folder, which));

export function saveAddress(folder: string, address: OpenBrowser): void {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const file = fileOf(folder, address);
  writeFileSync(`${file}.new`, JSON.stringify(address), { mode: 0o600 });
  renameSync(`${file}.new`, file);
}

export const newSecret = () => randomBytes(32).toString("hex");

function runs(pid: number | null): boolean {
  if (pid === null) return false;
  try { return process.kill(pid, 0); }
  catch { return false; }
}

const signed = (secret: string, text: string) => createHmac("sha256", secret).update(text).digest("hex");

/** Security: these texts hold a space, which no bot's encoded id does, so neither answer is ever a bot's key. */
export const relayProof = (secret: string, challenge: string) => signed(secret, `relay ${challenge}`);
export const endKey = (secret: string) => signed(secret, "end relay");

/** After a crash a saved pid and port can both be another program's, so the relay has to prove that it holds the secret. */
async function isRelay({ port, secret }: OpenBrowser): Promise<boolean> {
  const challenge = randomBytes(16).toString("hex");
  try {
    const answer = await fetch(`http://127.0.0.1:${port}/${challenge}`, { redirect: "error", signal: AbortSignal.timeout(2000) });
    return await answer.text() === relayProof(secret, challenge);
  } catch { return false; }
}

/** The browsers a bot can work in now. */
export async function openBrowsers(folder: string): Promise<OpenBrowser[]> {
  let names: string[];
  try { names = readdirSync(folder).filter((name) => name.endsWith(".json")); }
  catch { return []; }
  const saved = names.map((name) => read(join(folder, name))).filter((address): address is OpenBrowser => address !== null && runs(address.pid));
  const open = await Promise.all(saved.map(isRelay));
  return saved.filter((_address, at) => open[at]);
}

/** Where agent-browser reaches a bot's own tabs in that browser. A secret: it goes in the environment, never on a command line. */
export function botAddress({ port, secret }: OpenBrowser, bot: { id: string; name: string }): string {
  const id = encodeURIComponent(bot.id);
  return `ws://127.0.0.1:${port}/${id}/${signed(secret, id)}/${encodeURIComponent(bot.name)}`;
}

export function botOf(path: string, secret: string): { id: string; name: string } | null {
  const [, id = "", key = "", name = ""] = path.split("/");
  const given = Buffer.from(key);
  const right = Buffer.from(signed(secret, id));
  return given.length === right.length && timingSafeEqual(given, right) ? { id: decodeURIComponent(id), name: decodeURIComponent(name) } : null;
}

export async function endRelay({ port, secret }: OpenBrowser): Promise<void> {
  await fetch(`http://127.0.0.1:${port}/`, { method: "DELETE", headers: { authorization: endKey(secret) }, signal: AbortSignal.timeout(2000) }).catch(() => {});
}
