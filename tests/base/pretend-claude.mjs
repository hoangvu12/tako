#!/usr/bin/env node
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";

const [, startedAs, ...words] = process.argv, program = realpathSync(startedAs);
if (words[0] === "--version" && existsSync(`${program}.version`)) {
  console.log(readFileSync(`${program}.version`, "utf8"));
  process.exit();
}
const folder = process.env.CLAUDE_CONFIG_DIR ?? join(process.env.HOME, ".claude");
const door = connect({ port: Number(readFileSync(`${program}.port`, "utf8")), host: "127.0.0.1", allowHalfOpen: true });
const lastLine = "the program has read all it was given";
door.write(`${JSON.stringify({ words, folder, startedIn: process.cwd(), lastLine })}\n`);
process.stdin.pipe(door, { end: false });
process.stdin.on("end", () => door.end(words.includes("json") ? `\n${lastLine}\n` : undefined));
door.pipe(process.stdout);
let isSignedOut = false;
if (words[0] === "auth") door.on("data", (said) => { isSignedOut = JSON.parse(said).loggedIn === false; });
door.on("end", () => process.stdout.write("", () => process.exit(isSignedOut ? 1 : 0)));
