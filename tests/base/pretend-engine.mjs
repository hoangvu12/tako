#!/usr/bin/env node
import { readFileSync, realpathSync } from "node:fs";
import { connect } from "node:net";

const [, startedAs, ...words] = process.argv;
const door = connect({ port: Number(readFileSync(`${realpathSync(startedAs)}.port`, "utf8")), host: "127.0.0.1", allowHalfOpen: true });
door.write(`${JSON.stringify({ words, startedIn: process.cwd(), env: process.env })}\n`);
process.stdin.pipe(door);
door.pipe(process.stdout);
door.on("end", () => process.stdout.write("", () => process.exit()));
