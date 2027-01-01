import { spawn } from "node:child_process";
import { once } from "node:events";
import { onTestFinished } from "vite-plus/test";
import { takoCommand } from "./server-command.ts";
import { withinTimeLeft } from "./time-left.ts";

export interface ScriptEnded { code: number; said: { reply?: { text: string }; error?: string } }

export async function runsTheTakoCommand(address: string, home: string, words: string[]): Promise<ScriptEnded> {
  const [program, ...opening] = takoCommand(), command = spawn(program!, [...opening, ...words, "--json"], {
    stdio: ["ignore", "pipe", "pipe"],
    env: { HOME: home, TAKO_URL: address, ...(process.env.NODE_COMPILE_CACHE ? { NODE_COMPILE_CACHE: process.env.NODE_COMPILE_CACHE } : {}) },
  });
  onTestFinished(() => { command.kill("SIGKILL"); });
  let said = "", complained = "";
  command.stdout.setEncoding("utf8").on("data", (piece: string) => { said += piece; });
  command.stderr.setEncoding("utf8").on("data", (piece: string) => { complained += piece; });
  const [code] = await withinTimeLeft(`"tako ${words.join(" ")}" ends`, once(command, "close")) as [number];
  if (!said.trim()) throw new Error(`"tako ${words.join(" ")}" ended with ${code} and said nothing: ${complained}`);
  return { code, said: JSON.parse(said) as ScriptEnded["said"] };
}
