#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { join } from "node:path";

const { computers } = JSON.parse(readFileSync(join(import.meta.dirname, "computers.json"), "utf8"));
const [question, , address] = process.argv.slice(2);
const here = computers.find(({ folder }) => folder && process.env.TAKO_DATA_DIR.startsWith(folder));
const seen = ({ ip, name, owner }) => ({ HostName: name, UserID: owner, TailscaleIPs: [ip], Online: true });
const answers = {
  status: () => ({
    BackendState: "Running",
    Self: { ...seen(here), DNSName: `${here.name}.pretend.ts.net.` },
    Peer: Object.fromEntries(computers.filter((one) => one !== here).map((one) => [`nodekey:${one.ip}`, seen(one)])),
  }),
  whois: () => {
    const caller = computers.find(({ ip }) => ip === address);
    return caller && { Node: { Name: `${caller.name}.pretend.ts.net.` }, UserProfile: { ID: caller.owner, LoginName: `person-${caller.owner}@pretend` } };
  },
};
const answer = answers[question]?.();
if (!answer) process.exit(1);
console.log(JSON.stringify(answer));
