#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { connect } from "node:net";

const [, program, ...words] = process.argv;
const door = connect({ port: Number(readFileSync(`${program}.port`, "utf8")), host: "127.0.0.1", allowHalfOpen: true });
door.write(`${JSON.stringify(words)}\n`);
process.stdin.pipe(door);
door.pipe(process.stdout);
door.on("end", () => process.stdout.write("", () => process.exit()));
